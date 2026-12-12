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
  sid?: string;
  username: string;
  displayName: string;
  role: UserRole;
  idToken: string;
}

export interface BackchannelLogoutClaims {
  sid?: string;
  sub?: string;
  jti?: string;
  iat?: number;
}

const BACKCHANNEL_LOGOUT_EVENT = 'http://schemas.openid.net/event/backchannel-logout';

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

export function isHttpsRequest(req: IncomingMessage): boolean {
  if (process.env.TRUST_PROXY === '1') {
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    if (proto === 'https') return true;
    if (proto === 'http') return false;
  }
  return Boolean((req.socket as { encrypted?: boolean } | undefined)?.encrypted);
}

/**
 * Enforces that OpenID Connect Back-Channel Logout 1.0 endpoint can ONLY be reached
 * directly from inside the K3s cluster (pod-to-pod / ClusterIP), never via Cloudflare/Traefik.
 */
export function isClusterInternalRequest(req: IncomingMessage): boolean {
  const externalProxyHeaders = [
    'cf-connecting-ip',
    'x-forwarded-for',
    'x-forwarded-host',
    'x-real-ip',
    'forwarded',
  ];
  for (const h of externalProxyHeaders) {
    if (req.headers[h]) return false;
  }

  const rawAddr = String(req.socket?.remoteAddress || '').trim();
  if (!rawAddr) return false;
  const ip = rawAddr.startsWith('::ffff:') ? rawAddr.slice(7) : rawAddr;
  if (ip === '127.0.0.1' || ip === '::1') return true;

  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  // 10.0.0.0/8 (K3s pods 10.42.0.0/16 & services 10.43.0.0/16), 172.16.0.0/12, 192.168.0.0/16
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

export function isSameOriginPost(req: IncomingMessage): boolean {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
  if (!host) return false;
  const origin = String(req.headers.origin || '').trim();
  if (origin) {
    try {
      return new URL(origin).host.toLowerCase() === host;
    } catch {
      return false;
    }
  }
  const referer = String(req.headers.referer || '').trim();
  if (referer) {
    try {
      return new URL(referer).host.toLowerCase() === host;
    } catch {
      return false;
    }
  }
  return false;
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

export function deriveSubKey(secret: string, purpose: string): string {
  return crypto.createHmac('sha256', secret).update(`kt:${purpose}`).digest('hex');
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

/**
 * Strictly validates relative returnTo paths to prevent open redirects (/\evil.com, //evil.com)
 * and HTML/script injection (/</script>...).
 */
export function sanitizeReturnTo(raw: string): string {
  if (!raw || typeof raw !== 'string') return '/';
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return '/';
  if (/[\u0000-\u001f\u007f<>]/.test(raw)) return '/';
  try {
    const parsed = new URL(raw, 'https://invalid.local');
    if (parsed.origin !== 'https://invalid.local') return '/';
    const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    if (!normalized.startsWith('/') || normalized.startsWith('//')) return '/';
    return normalized;
  } catch {
    return '/';
  }
}

export function escapeInlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function renderPopupCallbackHtml(opts: { ok: boolean; returnTo?: string; error?: string }): string {
  const safeReturnTo = sanitizeReturnTo(opts.returnTo || '/');
  const payload = opts.ok
    ? { type: 'hostbynor-sso-success' }
    : { type: 'hostbynor-sso-error', error: String(opts.error || 'Đăng nhập SSO thất bại.').slice(0, 200) };
  const messageText = opts.ok
    ? 'Đăng nhập thành công. Đang đóng cửa sổ...'
    : 'Đăng nhập SSO không thành công. Bạn có thể đóng cửa sổ này.';

  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>HostByNor SSO</title></head><body><p>${messageText}</p><script>
(function () {
  var msg = ${escapeInlineJson(payload)};
  var fallback = ${escapeInlineJson(safeReturnTo)};
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      var bc = new BroadcastChannel('hostbynor-sso');
      bc.postMessage(msg);
      bc.close();
    }
  } catch (e) {}
  try {
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage(msg, window.location.origin);
      window.close();
      return;
    }
  } catch (e) {}
  if (msg.type === 'hostbynor-sso-success') {
    window.location.replace(fallback);
  }
})();
</script></body></html>`;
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
  const doc = await getDiscovery(cfg.issuer);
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
  if (popup) {
    authUrl.searchParams.set('display', 'popup');
  }

  return { url: authUrl.toString(), txCookie: signHmacJson(tx, deriveSubKey(secret, 'oidc_tx')) };
}

export async function handleOidcCallback(
  secret: string,
  txCookieValue: string,
  code: string,
  state: string
): Promise<{ claims: OidcUserClaims; returnTo: string; popup: boolean }> {
  const tx = verifyHmacJson<OidcTxState>(txCookieValue, deriveSubKey(secret, 'oidc_tx'));
  if (!tx || tx.exp < Math.floor(Date.now() / 1000) || tx.state !== state) {
    throw new Error('Phiên xác thực SSO không hợp lệ hoặc đã hết hạn.');
  }
  if (!code) {
    throw new Error('Thiếu mã xác thực (authorization code) từ máy chủ SSO.');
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
  const sid = typeof payload.sid === 'string' && payload.sid.trim() ? payload.sid.trim() : undefined;

  const rawUsername = String(
    payload.preferred_username || payload.nickname || payload.email || `user_${sub.slice(0, 8)}`
  )
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, '_')
    .slice(0, 26);

  const displayName = String(payload.name || payload.preferred_username || rawUsername).trim().slice(0, 80);
  const role = mapGroupsToRole(payload.groups);

  return {
    claims: { sub, sid, username: rawUsername, displayName, role, idToken: tokenJson.id_token },
    returnTo: sanitizeReturnTo(tx.returnTo),
    popup: Boolean(tx.popup),
  };
}

export function peekTxPopupFlag(secret: string, txCookieValue: string): boolean {
  const tx = verifyHmacJson<OidcTxState>(txCookieValue, deriveSubKey(secret, 'oidc_tx'));
  return Boolean(tx?.popup);
}

export async function verifyBackchannelLogoutToken(logoutToken: string): Promise<BackchannelLogoutClaims> {
  if (!logoutToken || logoutToken.length > 8192) {
    throw new Error('Missing or invalid logout_token');
  }
  const cfg = getOidcConfig();
  if (!cfg.issuer || !cfg.clientId) {
    throw new Error('OIDC is not configured');
  }
  const doc = await getDiscovery(cfg.issuer);
  const jwks = getJwks(doc.jwks_uri);
  const { payload } = await jwtVerify(logoutToken, jwks, {
    issuer: doc.issuer,
    audience: cfg.clientId,
  });

  if (payload.nonce !== undefined) {
    throw new Error('logout_token MUST NOT contain a nonce claim');
  }
  const events = payload.events as Record<string, unknown> | undefined;
  if (!events || typeof events !== 'object' || !(BACKCHANNEL_LOGOUT_EVENT in events)) {
    throw new Error('logout_token missing backchannel-logout event');
  }

  const sid = typeof payload.sid === 'string' && payload.sid.trim() ? payload.sid.trim() : undefined;
  const sub = typeof payload.sub === 'string' && payload.sub.trim() ? payload.sub.trim() : undefined;
  if (!sid && !sub) {
    throw new Error('logout_token must contain sid or sub');
  }

  const jti = typeof payload.jti === 'string' && payload.jti.trim() ? payload.jti.trim() : undefined;
  if (jti) {
    const nowSec = Math.floor(Date.now() / 1000);
    for (const [seenJti, expSec] of seenLogoutJtis) {
      if (expSec <= nowSec) seenLogoutJtis.delete(seenJti);
    }
    if (seenLogoutJtis.has(jti)) {
      throw new Error('Replayed logout_token jti');
    }
    const exp = typeof payload.exp === 'number' && payload.exp > nowSec ? payload.exp : nowSec + 300;
    seenLogoutJtis.set(jti, exp);
    if (seenLogoutJtis.size > 5000) {
      const oldest = seenLogoutJtis.keys().next().value;
      if (oldest) seenLogoutJtis.delete(oldest);
    }
  }

  return {
    sid,
    sub,
    jti,
    iat: typeof payload.iat === 'number' ? payload.iat : undefined,
  };
}

const seenLogoutJtis = new Map<string, number>();

function isAbsoluteHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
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
    if (isAbsoluteHttpUrl(cfg.postLogoutUri)) {
      endUrl.searchParams.set('post_logout_redirect_uri', cfg.postLogoutUri);
    }
    return endUrl.toString();
  } catch {
    return cfg.postLogoutUri;
  }
}
