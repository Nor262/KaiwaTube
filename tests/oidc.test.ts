import test from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage } from 'node:http';
import {
  escapeInlineJson,
  isClusterInternalRequest,
  renderPopupCallbackHtml,
  sanitizeReturnTo,
} from '../server/oidc.js';

test('sanitizeReturnTo blocks open redirects and XSS script payloads', () => {
  assert.equal(sanitizeReturnTo('/watch?v=abc'), '/watch?v=abc');
  assert.equal(sanitizeReturnTo('/'), '/');
  assert.equal(sanitizeReturnTo('//evil.com'), '/');
  assert.equal(sanitizeReturnTo('/\\evil.com'), '/');
  assert.equal(sanitizeReturnTo('https://evil.com'), '/');
  assert.equal(sanitizeReturnTo('/</script><script>alert(1)</script>'), '/');
  assert.equal(sanitizeReturnTo('/path\r\nSet-Cookie: a=1'), '/');
});

test('escapeInlineJson & renderPopupCallbackHtml never leak closing script tags', () => {
  const escaped = escapeInlineJson({ x: '</script><script>alert(1)</script>' });
  assert.ok(!escaped.includes('</script>'));
  const html = renderPopupCallbackHtml({
    ok: false,
    error: '</script><script>alert(document.domain)</script>',
  });
  assert.ok(!html.includes('</script><script>alert'));
  assert.ok(html.includes('BroadcastChannel'));
});

test('isClusterInternalRequest allows K3s pod IPs only when no external proxy headers exist', () => {
  const internalReq = {
    headers: {},
    socket: { remoteAddress: '::ffff:10.42.0.18' },
  } as unknown as IncomingMessage;
  assert.equal(isClusterInternalRequest(internalReq), true);

  const cloudflareReq = {
    headers: { 'cf-connecting-ip': '1.2.3.4' },
    socket: { remoteAddress: '::ffff:10.42.0.18' },
  } as unknown as IncomingMessage;
  assert.equal(isClusterInternalRequest(cloudflareReq), false);

  const traefikReq = {
    headers: { 'x-forwarded-for': '203.0.113.5' },
    socket: { remoteAddress: '::ffff:10.42.0.18' },
  } as unknown as IncomingMessage;
  assert.equal(isClusterInternalRequest(traefikReq), false);

  const publicIpReq = {
    headers: {},
    socket: { remoteAddress: '203.0.113.5' },
  } as unknown as IncomingMessage;
  assert.equal(isClusterInternalRequest(publicIpReq), false);
});
