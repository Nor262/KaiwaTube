import test from 'node:test';
import assert from 'node:assert/strict';
import type { ServerResponse } from 'node:http';
import {
  applyCommonSecurityHeaders,
  buildAppCspHeader,
  isSafeHttpUrl,
  isSingleKanji,
  isValidYouTubeVideoId,
} from '../server/security';
import { parseAppUrl } from '../src/utils/urlState';

test('applyCommonSecurityHeaders sets security headers without blocking iframe preview', () => {
  const headers = new Map<string, string>();
  const mockRes = {
    setHeader(name: string, value: string | string[]) {
      headers.set(name.toLowerCase(), Array.isArray(value) ? value.join(', ') : String(value));
    },
  } as unknown as ServerResponse;

  applyCommonSecurityHeaders(mockRes);

  assert.equal(headers.get('x-content-type-options'), 'nosniff');
  assert.equal(headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal(headers.has('x-frame-options'), false);
});

test('buildAppCspHeader permits iframe embedding and Nor Google Fonts while enforcing core CSP rules', () => {
  const devCsp = buildAppCspHeader(true);
  const prodCsp = buildAppCspHeader(false);

  assert.match(devCsp, /default-src 'self'/);
  assert.match(devCsp, /style-src[^;]*https:\/\/fonts\.googleapis\.com/);
  assert.match(devCsp, /font-src[^;]*https:\/\/fonts\.gstatic\.com/);
  assert.doesNotMatch(devCsp, /frame-ancestors/);
  assert.match(devCsp, /ws:/);

  assert.match(prodCsp, /default-src 'self'/);
  assert.match(prodCsp, /style-src[^;]*https:\/\/fonts\.googleapis\.com/);
  assert.match(prodCsp, /font-src[^;]*https:\/\/fonts\.gstatic\.com/);
  assert.match(prodCsp, /script-src[^;]*https:\/\/static\.cloudflareinsights\.com/);
  assert.match(prodCsp, /connect-src[^;]*https:\/\/cloudflareinsights\.com/);
  assert.doesNotMatch(prodCsp, /hostbynor\.id\.vn/);
  assert.doesNotMatch(prodCsp, /frame-ancestors/);
  assert.doesNotMatch(prodCsp, /\bws:/);
  assert.doesNotMatch(prodCsp, /\bwss:/);
});

test('core validators preserve strict input sanitization', () => {
  assert.equal(isValidYouTubeVideoId('8vM59WcKOFE'), true);
  assert.equal(isValidYouTubeVideoId('../admin'), false);
  assert.equal(isSingleKanji('本'), true);
  assert.equal(isSingleKanji('本日'), false);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), '');
});

test('parseAppUrl routes unknown paths to not_found while keeping valid and fallback routes safe', () => {
  assert.deepEqual(parseAppUrl({ pathname: '/', search: '' }), { mode: 'home' });
  assert.deepEqual(parseAppUrl({ pathname: '/search', search: '?q=anime' }), {
    mode: 'search',
    q: 'anime',
  });
  assert.deepEqual(parseAppUrl({ pathname: '/favorites', search: '' }), {
    mode: 'favorites',
  });
  assert.deepEqual(parseAppUrl({ pathname: '/watch', search: '?v=../../evil' }), {
    mode: 'home',
  });
  assert.deepEqual(parseAppUrl({ pathname: '/khong-ton-tai', search: '' }), {
    mode: 'not_found',
  });
});
