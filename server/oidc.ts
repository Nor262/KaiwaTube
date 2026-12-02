import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { UserRole } from './db.js';
import { getEnvVar } from './env.js';

interface OidcDiscoveryDoc {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  end_session_endpoint?: string;
}

interface OidcTxState {
  state: string;
  nonce: string;
  codeVerifier: string;
  returnTo: string;
  popup: boolean;
  exp: number;
}

export interface OidcUserClaims {
  sub: string;
  username: string;
  displayName: string;
  role: UserRole;
  idToken: string;
}

let cachedDiscovery: { issuer: string; doc: OidcDiscoveryDoc; fetchedAt: number } | null = null;
let cachedJwks: { uri: string; jwks: ReturnType<typeof createRemoteJWKSet> } | null = null;

export function getOidcConfig() {
  const issuer = getEnvVar('OIDC_ISSUER_URL').replace(/\/+$/, '');
  const clientId = getEnvVar('OIDC_CLIENT_ID');
  const clientSecret = getEnvVar('OIDC_CLIENT_SECRET');
  const redirectUri = getEnvVar('OIDC_REDIRECT_URI');
  const postLogoutUri = getEnvVar('OIDC_POST_LOGOUT_URI') || '/';
  return { issuer, clientId, clientSecret, redirectUri, postLogoutUri };
}

export function isOidcEnabled(): boolean {
  const cfg = getOidcConfig();
  return Boolean(cfg.issuer && cfg.clientId && cfg.clientSecret && cfg.redirectUri);
}

export function parseCookies(req: IncomingMessage): Record<string, string> {
  const header = req.headers.cookie || '';
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function fromBase64Url(input: string): string {
  const pad = input.length % 4 === 0 ? '' : '='.repeat(4 - (input.length % 4));
  return Buffer.from(input.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64').toString('utf8');
}

export function signHmacJson(payload: unknown, secret: string): string {
  const data = toBase64Url(JSON.stringify(payload));
  const sig = toBase64Url(crypto.createHmac('sha256', secret).update(data).digest());
  return `${data}.${sig}`;
}

export function verifyHmacJson<T>(token: string, secret: string): T | null {
  if (!token || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  if (!data || !sig) return null;
  const expected = toBase64Url(crypto.createHmac('sha256', secret).update(data).digest());
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(fromBase64Url(data)) as T;
  } catch {
    return null;
  }
}

export function sanitizeReturnTo(raw: string): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/';
  return raw;
}

async function getDiscovery(issuer: string): Promise<OidcDiscoveryDoc> {
  const now = Date.now();
  if (cachedDiscovery && cachedDiscovery.issuer === issuer && now - cachedDiscovery.fetchedAt < 300_000) {
    return cachedDiscovery.doc;
  }
  const res = await fetch(`${issuer}/.well-known/openid-configuration`);
  if (!res.ok) {
    throw new Error(`OIDC discovery failed (${res.status})`);
  }
  const doc = (await res.json()) as OidcDiscoveryDoc;
  cachedDiscovery = { issuer, doc, fetchedAt: now };
  return doc;
}

function getJwks(jwksUri: string) {
  if (!cachedJwks || cachedJwks.uri !== jwksUri) {
    cachedJwks = { uri: jwksUri, jwks: createRemoteJWKSet(new URL(jwksUri)) };
  }
  return cachedJwks.jwks;
}

export function mapGroupsToRole(groups: unknown): UserRole {
  if (!Array.isArray(groups)) return 'user';
  const normalized = new Set(groups.map((g) => String(g).trim().toLowerCase()));
  if (normalized.has('nor-admins') || normalized.has('kaiwatube-admins')) return 'admin';
  if (normalized.has('kaiwatube-contributors')) return 'contributor';
  return 'user';
}

export async function buildAuthorizationRedirect(
  secret: string,
  returnTo: string,
  popup: boolean
): Promise<{ url: string; txCookie: string }> {
  const cfg = getOidcConfig();
  const doc = await getDiscovery(`${cfg.issuer}`);
  const state = toBase64Url(crypto.randomBytes(24));
  const nonce = toBase64Url(crypto.randomBytes(24));
  const codeVerifier = toBase64Url(crypto.randomBytes(32));
  const codeChallenge = toBase64Url(crypto.createHash('sha256').update(codeVerifier).digest());

  const tx: OidcTxState = {
    state,
    nonce,
    codeVerifier,
    returnTo: sanitizeReturnTo(returnTo),
    popup,
    exp: Math.floor(Date.now() / 1000) + 600,
  };

  const authUrl = new URL(doc.authorization_endpoint);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', cfg.clientId);
  authUrl.searchParams.set('redirect_uri', cfg.redirectUri);
  authUrl.searchParams.set('scope', 'openid profile email');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('nonce', nonce);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');

  return { url: authUrl.toString(), txCookie: signHmacJson(tx, secret) };
}

export async function handleOidcCallback(
  secret: string,
  txCookieValue: string,
  code: string,
  state: string
): Promise<{ claims: OidcUserClaims; returnTo: string; popup: boolean }> {
  const tx = verifyHmacJson<OidcTxState>(txCookieValue, secret);
  if (!tx || tx.exp < Math.floor(Date.now() / 1000) || tx.state !== state) {
    throw new Error('Phiên xác thực SSO không hợp lệ hoặc đã hết hạn.');
  }

  const cfg = getOidcConfig();
  const doc = await getDiscovery(cfg.issuer);

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: cfg.redirectUri,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    code_verifier: tx.codeVerifier,
  });

  const tokenRes = await fetch(doc.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!tokenRes.ok) {
    throw new Error(`OIDC token exchange failed (${tokenRes.status})`);
  }
  const tokenJson = (await tokenRes.json()) as { id_token?: string };
  if (!tokenJson.id_token) {
    throw new Error('Missing id_token from OIDC provider');
  }

  const jwks = getJwks(doc.jwks_uri);
  const { payload } = await jwtVerify(tokenJson.id_token, jwks, {
    issuer: doc.issuer,
    audience: cfg.clientId,
  });

  if (payload.nonce !== tx.nonce) {
    throw new Error('OIDC nonce mismatch');
  }

  const sub = String(payload.sub || '').trim();
  if (!sub) {
    throw new Error('Missing sub claim in id_token');
  }

  const rawUsername = String(
    payload.preferred_username || payload.nickname || payload.email || `user_${sub.slice(0, 8)}`
  )
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, '_')
    .slice(0, 32);

  const displayName = String(payload.name || payload.preferred_username || rawUsername).trim().slice(0, 80);
  const role = mapGroupsToRole(payload.groups);

  return {
    claims: { sub, username: rawUsername, displayName, role, idToken: tokenJson.id_token },
    returnTo: tx.returnTo,
    popup: tx.popup,
  };
}

export async function buildEndSessionUrl(idTokenHint?: string): Promise<string> {
  const cfg = getOidcConfig();
  if (!cfg.issuer) return cfg.postLogoutUri;
  try {
    const doc = await getDiscovery(cfg.issuer);
    if (!doc.end_session_endpoint) return cfg.postLogoutUri;
    const endUrl = new URL(doc.end_session_endpoint);
    if (idTokenHint) {
      endUrl.searchParams.set('id_token_hint', idTokenHint);
    }
    endUrl.searchParams.set('post_logout_redirect_uri', cfg.postLogoutUri);
    return endUrl.toString();
  } catch {
    return cfg.postLogoutUri;
  }
}
