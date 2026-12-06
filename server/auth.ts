import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  getDb,
  getJwtSecret,
  normalizeDbTimestamp,
  type DbUser,
  type UserRole,
} from './db.js';
import { getEnvVar } from './env.js';
import {
  buildAuthorizationRedirect,
  buildEndSessionUrl,
  handleOidcCallback,
  isClusterInternalRequest,
  isHttpsRequest,
  isOidcEnabled,
  isSameOriginPost,
  parseCookies,
  peekTxPopupFlag,
  renderPopupCallbackHtml,
  verifyBackchannelLogoutToken,
} from './oidc.js';
import { getRequestUrl, readJsonBody, readTextBody, sendJson } from './httpUtils.js';
import {
  SlidingWindowRateLimiter,
  enforceRateLimit,
  escapeLikePattern,
  getClientIp,
  parsePositiveIntId,
  sanitizeText,
} from './security.js';

const JWT_ISSUER = 'kaiwatube';
const JWT_AUDIENCE = 'kaiwatube-client';
const MAX_PASSWORD_LENGTH = 128;

const loginIpLimiter = new SlidingWindowRateLimiter(15, 15 * 60 * 1000);
const loginAccountLimiter = new SlidingWindowRateLimiter(10, 15 * 60 * 1000);
const registerIpLimiter = new SlidingWindowRateLimiter(8, 30 * 60 * 1000);
const claimAdminIpLimiter = new SlidingWindowRateLimiter(5, 30 * 60 * 1000);

export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
  createdAt: string;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function safeCompareSecret(provided: string, configured: string): boolean {
  if (!provided || !configured) return false;
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(configured).digest();
  return crypto.timingSafeEqual(a, b);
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
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/') + pad;
  return Buffer.from(b64, 'base64').toString('utf8');
}

const SESSION_TTL_SECONDS = 60 * 60 * 24; // 24 hours (aligned with id_token TTL)

async function signToken(
  userId: number,
  oidcMeta?: { sid?: string; oidcSub?: string }
): Promise<string> {
  const secret = await getJwtSecret();
  const nowSec = Math.floor(Date.now() / 1000);
  const header = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const exp = nowSec + SESSION_TTL_SECONDS;
  const payload = toBase64Url(
    JSON.stringify({
      sub: userId,
      iss: JWT_ISSUER,
      aud: JWT_AUDIENCE,
      iat: nowSec,
      exp,
      ...(oidcMeta?.sid ? { sid: oidcMeta.sid } : {}),
      ...(oidcMeta?.oidcSub ? { oidcSub: oidcMeta.oidcSub } : {}),
    })
  );
  const data = `${header}.${payload}`;
  const sig = crypto.createHmac('sha256', secret).update(data).digest();
  return `${data}.${toBase64Url(sig)}`;
}

async function verifyToken(
  token: string
): Promise<{ userId: number; sid?: string; oidcSub?: string; iat: number } | null> {
  try {
    if (!token || token.length > 2048) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigPart] = parts;
    if (!headerB64 || !payloadB64 || !sigPart) return null;

    const parsedHeader = JSON.parse(fromBase64Url(headerB64));
    if (
      !parsedHeader ||
      typeof parsedHeader !== 'object' ||
      parsedHeader.alg !== 'HS256' ||
      (parsedHeader.typ !== undefined && parsedHeader.typ !== 'JWT')
    ) {
      return null;
    }

    const secret = await getJwtSecret();
    const data = `${headerB64}.${payloadB64}`;
    const expectedSig = toBase64Url(
      crypto.createHmac('sha256', secret).update(data).digest()
    );
    const a = Buffer.from(sigPart);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }

    const decoded = JSON.parse(fromBase64Url(payloadB64));
    if (!decoded || typeof decoded !== 'object') return null;
    if (
      typeof decoded.sub !== 'number' ||
      !Number.isSafeInteger(decoded.sub) ||
      decoded.sub <= 0
    ) {
      return null;
    }
    if (decoded.iss !== JWT_ISSUER || decoded.aud !== JWT_AUDIENCE) {
      return null;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof decoded.exp !== 'number' || !Number.isFinite(decoded.exp) || decoded.exp <= nowSec) {
      return null;
    }
    if (typeof decoded.iat === 'number' && decoded.iat > nowSec + 60) {
      return null;
    }
    return {
      userId: decoded.sub,
      sid: typeof decoded.sid === 'string' ? decoded.sid : undefined,
      oidcSub: typeof decoded.oidcSub === 'string' ? decoded.oidcSub : undefined,
      iat: typeof decoded.iat === 'number' ? decoded.iat : 0,
    };
  } catch {
    return null;
  }
}

export function sanitizeUser(row: DbUser): AuthUser {
  return {
    id: Number(row.id),
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    createdAt: normalizeDbTimestamp(row.created_at),
  };
}

export async function getAuthUser(req: IncomingMessage): Promise<AuthUser | null> {
  const cookies = parseCookies(req);
  let token = cookies.kt_session || '';
  if (!token && !isOidcEnabled()) {
    const authHeader = req.headers.authorization || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match) token = match[1].trim();
  }
  if (!token) return null;
  const decoded = await verifyToken(token);
  if (!decoded) return null;

  const db = await getDb();
  if (decoded.sid || decoded.oidcSub) {
    const revokedTable = db.table('revoked_oidc_sessions');
    const nowSec = Math.floor(Date.now() / 1000);
    if (decoded.sid) {
      const revokedBySid = await db.queryOne<{ id: number }>(
        `SELECT id FROM ${revokedTable} WHERE sid = ? AND expires_at > ? LIMIT 1`,
        [decoded.sid, nowSec]
      );
      if (revokedBySid) return null;
    }
    if (decoded.oidcSub) {
      const revokedBySub = await db.queryOne<{ id: number }>(
        `SELECT id FROM ${revokedTable} WHERE sub = ? AND sid IS NULL AND revoked_at >= ? AND expires_at > ? LIMIT 1`,
        [decoded.oidcSub, decoded.iat, nowSec]
      );
      if (revokedBySub) return null;
    }
  }

  const row = await db.queryOne<DbUser>(
    `SELECT id, username, display_name, role, created_at FROM ${db.table('users')} WHERE id = ?`,
    [decoded.userId]
  );
  return row ? sanitizeUser(row) : null;
}

export function canPublishCommunitySub(user: AuthUser | null): boolean {
  return Boolean(user && (user.role === 'admin' || user.role === 'contributor'));
}

export async function handleAuthRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (!pathname.startsWith('/api/auth/') && !pathname.startsWith('/api/admin/')) {
    return false;
  }

  const db = await getDb();
  const usersTable = db.table('users');
  const method = (req.method || 'GET').toUpperCase();
  const clientIp = getClientIp(req);

  if (pathname === '/api/auth/config' && method === 'GET') {
    sendJson(res, 200, {
      mode: isOidcEnabled() ? 'oidc' : 'local',
      loginUrl: '/api/auth/oidc/login',
      logoutUrl: '/api/auth/oidc/logout',
    });
    return true;
  }

  const secureFlag = isHttpsRequest(req) ? '; Secure' : '';

  if (pathname === '/api/auth/oidc/login' && method === 'GET') {
    if (!isOidcEnabled()) {
      sendJson(res, 404, { error: 'OIDC chưa được cấu hình.' });
      return true;
    }
    const reqUrl = getRequestUrl(req);
    const returnTo = reqUrl.searchParams.get('returnTo') || '/';
    const popup = reqUrl.searchParams.get('popup') === '1';
    const secret = await getJwtSecret();
    const { url, txCookie } = await buildAuthorizationRedirect(secret, returnTo, popup);
    res.setHeader(
      'Set-Cookie',
      `kt_oidc_tx=${encodeURIComponent(txCookie)}; Path=/; HttpOnly; SameSite=Lax${secureFlag}; Max-Age=600`
    );
    res.writeHead(302, { Location: url });
    res.end();
    return true;
  }

  if (pathname === '/api/auth/oidc/callback' && method === 'GET') {
    if (!isOidcEnabled()) {
      sendJson(res, 404, { error: 'OIDC chưa được cấu hình.' });
      return true;
    }
    const reqUrl = getRequestUrl(req);
    const oidcError = reqUrl.searchParams.get('error') || '';
    const oidcErrorDesc = reqUrl.searchParams.get('error_description') || '';
    const code = reqUrl.searchParams.get('code') || '';
    const state = reqUrl.searchParams.get('state') || '';
    const cookies = parseCookies(req);
    const secret = await getJwtSecret();
    const isPopupHint = peekTxPopupFlag(secret, cookies.kt_oidc_tx || '');

    if (oidcError) {
      res.setHeader(
        'Set-Cookie',
        `kt_oidc_tx=; Path=/; HttpOnly; SameSite=Lax${secureFlag}; Max-Age=0`
      );
      const errMsg = oidcErrorDesc || `Đăng nhập SSO bị hủy (${oidcError}).`;
      if (isPopupHint) {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; base-uri 'none'",
        });
        res.end(renderPopupCallbackHtml({ ok: false, error: errMsg }));
        return true;
      }
      res.writeHead(302, { Location: '/' });
      res.end();
      return true;
    }

    try {
      const { claims, returnTo, popup } = await handleOidcCallback(
        secret,
        cookies.kt_oidc_tx || '',
        code,
        state
      );

      let userRow = await db.queryOne<DbUser>(
        `SELECT id, username, display_name, role, created_at FROM ${usersTable} WHERE oidc_sub = ?`,
        [claims.sub]
      );

      if (!userRow) {
        // Strictly identify users by oidc_sub; never hijack an existing local account by username match.
        let candidateUsername = claims.username || `user_${claims.sub.slice(0, 8)}`;
        const collision = await db.queryOne<{ id: number }>(
          `SELECT id FROM ${usersTable} WHERE username = ?`,
          [candidateUsername]
        );
        if (collision) {
          candidateUsername = `${candidateUsername.slice(0, 24)}_${crypto.randomBytes(3).toString('hex')}`;
        }
        const pwHash = hashPassword(crypto.randomBytes(24).toString('hex'));
        const newId = await db.insertReturningId(
          `INSERT INTO ${usersTable} (username, display_name, password_hash, role, oidc_sub) VALUES (?, ?, ?, ?, ?)`,
          [candidateUsername, claims.displayName, pwHash, claims.role, claims.sub]
        );
        userRow = await db.queryOne<DbUser>(
          `SELECT id, username, display_name, role, created_at FROM ${usersTable} WHERE id = ?`,
          [newId]
        );
      } else {
        await db.execute(
          `UPDATE ${usersTable} SET display_name = ?, role = ? WHERE id = ?`,
          [claims.displayName, claims.role, userRow.id]
        );
      }

      if (!userRow) {
        throw new Error('Không thể khởi tạo tài khoản người dùng.');
      }

      const sessionToken = await signToken(Number(userRow.id), {
        sid: claims.sid,
        oidcSub: claims.sub,
      });
      res.setHeader('Set-Cookie', [
        `kt_oidc_tx=; Path=/; HttpOnly; SameSite=Lax${secureFlag}; Max-Age=0`,
        `kt_session=${encodeURIComponent(sessionToken)}; Path=/; HttpOnly; SameSite=Lax${secureFlag}; Max-Age=${SESSION_TTL_SECONDS}`,
        `kt_id_token=${encodeURIComponent(claims.idToken)}; Path=/; HttpOnly; SameSite=Lax${secureFlag}; Max-Age=${SESSION_TTL_SECONDS}`,
      ]);

      if (popup) {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; base-uri 'none'",
        });
        res.end(renderPopupCallbackHtml({ ok: true, returnTo }));
        return true;
      }

      res.writeHead(302, { Location: returnTo });
      res.end();
      return true;
    } catch (err: any) {
      res.setHeader(
        'Set-Cookie',
        `kt_oidc_tx=; Path=/; HttpOnly; SameSite=Lax${secureFlag}; Max-Age=0`
      );
      const errMsg = err?.message || 'Đăng nhập SSO thất bại.';
      if (isPopupHint) {
        res.writeHead(400, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; base-uri 'none'",
        });
        res.end(renderPopupCallbackHtml({ ok: false, error: errMsg }));
        return true;
      }
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(errMsg);
      return true;
    }
  }

  if (pathname === '/api/auth/oidc/backchannel-logout' && method === 'POST') {
    if (!isClusterInternalRequest(req)) {
      console.warn('[KaiwaTube][Back-Channel Logout] Rejected non-cluster request');
      sendJson(res, 403, { error: 'Forbidden: cluster-internal endpoint only.' });
      return true;
    }
    if (!isOidcEnabled()) {
      sendJson(res, 404, { error: 'OIDC chưa được cấu hình.' });
      return true;
    }
    try {
      const rawBody = await readTextBody(req, 16 * 1024);
      const params = new URLSearchParams(rawBody);
      const logoutToken = params.get('logout_token') || '';
      const claims = await verifyBackchannelLogoutToken(logoutToken);
      const nowSec = Math.floor(Date.now() / 1000);
      const expiresAt = nowSec + SESSION_TTL_SECONDS + 3600;
      const revokedTable = db.table('revoked_oidc_sessions');

      await db.execute(
        `INSERT INTO ${revokedTable} (sid, sub, revoked_at, expires_at) VALUES (?, ?, ?, ?)`,
        [claims.sid ?? null, claims.sub ?? null, nowSec, expiresAt]
      );
      await db.execute(`DELETE FROM ${revokedTable} WHERE expires_at <= ?`, [nowSec]);
      console.info(
        `[KaiwaTube][Back-Channel Logout] Revoked sid=${claims.sid ?? '-'} sub=${claims.sub ?? '-'}`
      );
      sendJson(res, 200, { ok: true });
      return true;
    } catch (err: any) {
      console.warn('[KaiwaTube][Back-Channel Logout] Invalid logout_token:', err?.message);
      sendJson(res, 400, { error: err?.message || 'Invalid logout_token' });
      return true;
    }
  }

  if ((pathname === '/api/auth/oidc/logout' || pathname === '/api/auth/logout') && (method === 'GET' || method === 'POST')) {
    if (method === 'POST' && !isSameOriginPost(req)) {
      sendJson(res, 403, { error: 'Invalid origin for logout request.' });
      return true;
    }
    const cookies = parseCookies(req);
    const idTokenHint = cookies.kt_id_token || '';
    res.setHeader('Set-Cookie', [
      `kt_session=; Path=/; HttpOnly; SameSite=Lax${secureFlag}; Max-Age=0`,
      `kt_id_token=; Path=/; HttpOnly; SameSite=Lax${secureFlag}; Max-Age=0`,
    ]);
    const endUrl = isOidcEnabled() ? await buildEndSessionUrl(idTokenHint) : '/';
    if (method === 'POST') {
      sendJson(res, 200, { ok: true, logoutUrl: endUrl });
      return true;
    }
    res.writeHead(302, { Location: endUrl });
    res.end();
    return true;
  }

  if (pathname === '/api/auth/register' && method === 'POST') {
    if (isOidcEnabled()) {
      sendJson(res, 403, { error: 'Vui lòng đăng ký qua HostByNor SSO.' });
      return true;
    }
    if (
      !enforceRateLimit(
        registerIpLimiter,
        `reg:${clientIp}`,
        res,
        'Bạn đã đăng ký quá nhiều lần. Vui lòng thử lại sau ít phút.'
      )
    ) {
      return true;
    }

    const body = await readJsonBody(req, 16 * 1024);
    const rawUsername = String(body.username || '').trim().toLowerCase();
    const displayName = sanitizeText(body.displayName || rawUsername, 80) || rawUsername;
    const password = typeof body.password === 'string' ? body.password : String(body.password || '');
    const adminSecret = sanitizeText(body.adminSecret || '', 256);

    if (!/^[a-z0-9_.-]{3,32}$/.test(rawUsername)) {
      sendJson(res, 400, {
        error: 'Tên đăng nhập phải dài 3–32 ký tự (chữ thường, số, ., _, -).',
      });
      return true;
    }
    if (password.length < 6 || password.length > MAX_PASSWORD_LENGTH) {
      sendJson(res, 400, { error: 'Mật khẩu phải dài từ 6 đến 128 ký tự.' });
      return true;
    }

    let role: UserRole = 'user';
    if (adminSecret) {
      if (
        !enforceRateLimit(
          claimAdminIpLimiter,
          `claim:${clientIp}`,
          res,
          'Thử mã kích hoạt Admin quá nhiều lần. Vui lòng thử lại sau 30 phút.'
        )
      ) {
        return true;
      }
      const configuredSecret = getEnvVar('ADMIN_SECRET');
      if (!configuredSecret) {
        sendJson(res, 403, { error: 'Máy chủ chưa cấu hình ADMIN_SECRET.' });
        return true;
      }
      if (!safeCompareSecret(adminSecret, configuredSecret)) {
        sendJson(res, 403, { error: 'Mã kích hoạt Admin không chính xác.' });
        return true;
      }
      role = 'admin';
    }

    const existing = await db.queryOne<{ id: number }>(
      `SELECT id FROM ${usersTable} WHERE username = ?`,
      [rawUsername]
    );
    if (existing) {
      sendJson(res, 409, { error: 'Tên đăng nhập này đã tồn tại.' });
      return true;
    }

    const pwHash = hashPassword(password);
    const newId = await db.insertReturningId(
      `INSERT INTO ${usersTable} (username, display_name, password_hash, role) VALUES (?, ?, ?, ?)`,
      [rawUsername, displayName, pwHash, role]
    );

    const created = (await db.queryOne<DbUser>(
      `SELECT id, username, display_name, role, created_at FROM ${usersTable} WHERE id = ?`,
      [newId]
    )) as DbUser;

    const token = await signToken(Number(created.id));
    sendJson(res, 201, { token, user: sanitizeUser(created) });
    return true;
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    if (isOidcEnabled()) {
      sendJson(res, 403, { error: 'Vui lòng đăng nhập qua HostByNor SSO.' });
      return true;
    }
    if (
      !enforceRateLimit(
        loginIpLimiter,
        `login:${clientIp}`,
        res,
        'Đăng nhập sai hoặc thao tác quá nhiều lần. Vui lòng thử lại sau ít phút.'
      )
    ) {
      return true;
    }

    const body = await readJsonBody(req, 16 * 1024);
    const rawUsername = String(body.username || '').trim().toLowerCase();
    const password = typeof body.password === 'string' ? body.password : String(body.password || '');

    if (!rawUsername || !password || rawUsername.length > 64 || password.length > MAX_PASSWORD_LENGTH) {
      sendJson(res, 400, { error: 'Vui lòng nhập tên đăng nhập và mật khẩu hợp lệ.' });
      return true;
    }

    if (
      !enforceRateLimit(
        loginAccountLimiter,
        `login-acct:${clientIp}:${rawUsername}`,
        res,
        'Tài khoản đang tạm giới hạn do thử đăng nhập nhiều lần. Vui lòng đợi ít phút.'
      )
    ) {
      return true;
    }

    const row = await db.queryOne<DbUser>(
      `SELECT id, username, display_name, password_hash, role, created_at FROM ${usersTable} WHERE username = ?`,
      [rawUsername]
    );

    if (!row || !verifyPassword(password, row.password_hash)) {
      sendJson(res, 401, { error: 'Sai tên đăng nhập hoặc mật khẩu.' });
      return true;
    }

    const token = await signToken(Number(row.id));
    sendJson(res, 200, { token, user: sanitizeUser(row) });
    return true;
  }

  if (pathname === '/api/auth/me' && method === 'GET') {
    const user = await getAuthUser(req);
    if (!user) {
      const cookies = parseCookies(req);
      if (cookies.kt_session || cookies.kt_id_token) {
        res.setHeader('Set-Cookie', [
          `kt_session=; Path=/; HttpOnly; SameSite=Lax${secureFlag}; Max-Age=0`,
          `kt_id_token=; Path=/; HttpOnly; SameSite=Lax${secureFlag}; Max-Age=0`,
        ]);
      }
      sendJson(res, 401, { user: null, error: 'Chưa đăng nhập.' });
      return true;
    }
    sendJson(res, 200, { user });
    return true;
  }

  if (pathname === '/api/auth/claim-admin' && method === 'POST') {
    if (isOidcEnabled()) {
      sendJson(res, 403, { error: 'Phân quyền Admin được quản lý qua HostByNor SSO.' });
      return true;
    }
    const user = await getAuthUser(req);
    if (!user) {
      sendJson(res, 401, { error: 'Bạn cần đăng nhập trước.' });
      return true;
    }
    if (
      !enforceRateLimit(
        claimAdminIpLimiter,
        `claim:${clientIp}:${user.id}`,
        res,
        'Thử mã kích hoạt Admin quá nhiều lần. Vui lòng thử lại sau 30 phút.'
      )
    ) {
      return true;
    }

    const body = await readJsonBody(req, 8 * 1024);
    const adminSecret = sanitizeText(body.adminSecret || '', 256);
    const configuredSecret = getEnvVar('ADMIN_SECRET');
    if (!configuredSecret) {
      sendJson(res, 403, { error: 'Máy chủ chưa cấu hình ADMIN_SECRET.' });
      return true;
    }
    if (!safeCompareSecret(adminSecret, configuredSecret)) {
      sendJson(res, 403, { error: 'Mã kích hoạt Admin không chính xác.' });
      return true;
    }

    await db.execute(`UPDATE ${usersTable} SET role = ? WHERE id = ?`, ['admin', user.id]);
    const updated = (await db.queryOne<DbUser>(
      `SELECT id, username, display_name, role, created_at FROM ${usersTable} WHERE id = ?`,
      [user.id]
    )) as DbUser;

    sendJson(res, 200, { user: sanitizeUser(updated) });
    return true;
  }

  // Admin: list users & manage permissions
  if (pathname === '/api/admin/users' && method === 'GET') {
    const actor = await getAuthUser(req);
    if (!actor || actor.role !== 'admin') {
      sendJson(res, 403, { error: 'Chỉ Admin mới có quyền xem danh sách tài khoản.' });
      return true;
    }

    const url = getRequestUrl(req);
    const q = sanitizeText(url.searchParams.get('q') || '', 64).toLowerCase();
    const escapedQ = q ? `%${escapeLikePattern(q)}%` : '';
    const rows = q
      ? await db.queryAll<DbUser>(
          `SELECT id, username, display_name, role, created_at FROM ${usersTable}
           WHERE username LIKE ? ESCAPE '\\' OR LOWER(display_name) LIKE ? ESCAPE '\\'
           ORDER BY created_at DESC LIMIT 100`,
          [escapedQ, escapedQ]
        )
      : await db.queryAll<DbUser>(
          `SELECT id, username, display_name, role, created_at FROM ${usersTable}
           ORDER BY created_at DESC LIMIT 100`
        );

    sendJson(res, 200, { users: rows.map(sanitizeUser) });
    return true;
  }

  const roleMatch = pathname.match(/^\/api\/admin\/users\/([1-9]\d*)\/role$/);
  if (roleMatch && method === 'PATCH') {
    const actor = await getAuthUser(req);
    if (!actor || actor.role !== 'admin') {
      sendJson(res, 403, { error: 'Chỉ Admin mới có quyền phân quyền tài khoản.' });
      return true;
    }

    const targetId = parsePositiveIntId(roleMatch[1]);
    if (!targetId) {
      sendJson(res, 400, { error: 'ID tài khoản không hợp lệ.' });
      return true;
    }

    const body = await readJsonBody(req, 8 * 1024);
    const nextRole = String(body.role || '') as UserRole;
    if (!['user', 'contributor', 'admin'].includes(nextRole)) {
      sendJson(res, 400, { error: 'Vai trò không hợp lệ (chọn user, contributor hoặc admin).' });
      return true;
    }

    if (targetId === actor.id && nextRole !== 'admin') {
      const adminCountRow = await db.queryOne<{ cnt: number | string }>(
        `SELECT COUNT(*) as cnt FROM ${usersTable} WHERE role = 'admin'`
      );
      if (Number(adminCountRow?.cnt || 0) <= 1) {
        sendJson(res, 400, {
          error: 'Không thể tự hạ quyền khi bạn là Admin duy nhất.',
        });
        return true;
      }
    }

    await db.execute(`UPDATE ${usersTable} SET role = ? WHERE id = ?`, [nextRole, targetId]);
    const updated = await db.queryOne<DbUser>(
      `SELECT id, username, display_name, role, created_at FROM ${usersTable} WHERE id = ?`,
      [targetId]
    );
    if (!updated) {
      sendJson(res, 404, { error: 'Không tìm thấy tài khoản.' });
      return true;
    }

    sendJson(res, 200, { user: sanitizeUser(updated) });
    return true;
  }

  if (pathname === '/api/admin/reports' && method === 'GET') {
    const actor = await getAuthUser(req);
    if (!actor || actor.role !== 'admin') {
      sendJson(res, 403, { error: 'Chỉ Admin mới có quyền xem báo cáo phụ đề.' });
      return true;
    }

    const rawReports = await db.queryAll<Record<string, any>>(
      `SELECT r.id, r.community_sub_id, r.reason, r.created_at,
              u.username AS reporter_username,
              cs.video_id, cs.title AS sub_title, cs.author_name, cs.source_type
       FROM ${db.table('subtitle_reports')} r
       JOIN ${usersTable} u ON u.id = r.user_id
       JOIN ${db.table('community_subtitles')} cs ON cs.id = r.community_sub_id
       ORDER BY r.created_at DESC LIMIT 100`
    );

    const reports = rawReports.map((r) => ({
      id: Number(r.id),
      community_sub_id: Number(r.community_sub_id),
      reason: r.reason,
      created_at: normalizeDbTimestamp(r.created_at),
      reporter_username: r.reporter_username,
      video_id: r.video_id,
      sub_title: r.sub_title,
      author_name: r.author_name,
      source_type: r.source_type,
    }));

    sendJson(res, 200, { reports });
    return true;
  }

  return false;
}
