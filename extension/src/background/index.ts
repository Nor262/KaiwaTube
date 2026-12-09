interface ProxyFetchRequest {
  type: 'PROXY_FETCH';
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

const ALLOWED_PROXY_HOSTS = new Set([
  'kaiwatube.hostbynor.id.vn',
  'kaiwatube.vercel.app',
  'translate.googleapis.com',
  'generativelanguage.googleapis.com',
  'api.dictionaryapi.dev',
]);

function isAllowedProxyUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol === 'https:') {
      return (
        ALLOWED_PROXY_HOSTS.has(u.hostname) ||
        u.hostname.endsWith('.vercel.app') ||
        u.hostname === 'localhost'
      );
    }
    if (u.protocol === 'http:') {
      return u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    }
    return false;
  } catch {
    return false;
  }
}

chrome.runtime.onMessage.addListener((message: ProxyFetchRequest, _sender, sendResponse) => {
  if (!message || message.type !== 'PROXY_FETCH') return false;

  if (!isAllowedProxyUrl(message.url)) {
    sendResponse({ ok: false, status: 403, error: 'Blocked proxy URL' });
    return false;
  }

  (async () => {
    try {
      const host = new URL(message.url).hostname;
      const isKaiwaTubeHost =
        host === 'kaiwatube.hostbynor.id.vn' ||
        host === 'kaiwatube.vercel.app' ||
        host.endsWith('.vercel.app') ||
        host === 'localhost' ||
        host === '127.0.0.1';
      const res = await fetch(message.url, {
        method: message.method || 'GET',
        headers: message.headers,
        body: message.body,
        credentials: isKaiwaTubeHost ? 'include' : 'omit',
        signal: AbortSignal.timeout(message.timeoutMs || 25_000),
      });
      const text = await res.text();
      sendResponse({ ok: res.ok, status: res.status, text });
    } catch (err: any) {
      sendResponse({
        ok: false,
        status: 0,
        error: err?.message || 'Network error in background proxy',
      });
    }
  })();

  return true;
});
