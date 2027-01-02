import { revisionError } from './revision-contract.js';

function browserWebSocket(endpoint, value, expectedInstance) {
  const http = new URL(endpoint);
  const ws = new URL(value);
  if (http.protocol !== 'http:' || http.hostname !== '127.0.0.1' ||
      ws.protocol !== 'ws:' || ws.hostname !== http.hostname || ws.port !== http.port ||
      ws.username || ws.password || ws.search || ws.hash ||
      !/^\/devtools\/browser\/[a-zA-Z0-9-]{1,128}$/.test(ws.pathname) ||
      (expectedInstance && ws.pathname !== expectedInstance)) {
    throw revisionError('WEB_TARGET_STALE', 'The browser endpoint or instance changed before attachment.');
  }
  return ws.href;
}

function probeWebSocket(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const finish = (error) => {
      clearTimeout(timer);
      socket.removeEventListener('open', opened);
      socket.removeEventListener('error', failed);
      try { socket.close(); } catch {}
      error ? reject(error) : resolve();
    };
    const opened = () => finish();
    const failed = () => finish(new Error('WebSocket handshake failed'));
    const timer = setTimeout(() => finish(new DOMException('WebSocket deadline exceeded', 'TimeoutError')), timeoutMs);
    socket.addEventListener('open', opened, { once: true });
    socket.addEventListener('error', failed, { once: true });
  });
}

export async function attachSharedBrowser({
  endpoint, timeoutMs = 15000, expectedInstance, chromium,
  platform = process.platform, fetchVersion = fetch, probe = probeWebSocket,
}) {
  const total = Math.min(60000, Math.max(250, Number.isFinite(timeoutMs) ? timeoutMs : 15000));
  const started = performance.now();
  const timings = {};
  let stage = 'version';
  let cdpBrowser;
  const remaining = () => {
    const ms = Math.floor(total - (performance.now() - started));
    if (ms < 1) throw new DOMException('Attachment deadline exceeded', 'TimeoutError');
    return ms;
  };
  const run = async (name, fn) => {
    stage = name;
    const before = performance.now();
    try { return await fn(); }
    finally { timings[name] = Math.round(performance.now() - before); }
  };
  try {
    const ws = await run('version', async () => {
      const response = await fetchVersion(endpoint + '/json/version', {
        redirect: 'error', signal: AbortSignal.timeout(remaining())
      });
      if (!response.ok) throw new Error('CDP version endpoint failed');
      const version = await response.json();
      try { return browserWebSocket(endpoint, version.webSocketDebuggerUrl, expectedInstance); }
      catch (error) {
        if (error.webStatus) throw error;
        throw new Error('Invalid CDP browser endpoint');
      }
    });
    await run('websocket', () => probe(ws, remaining()));
    cdpBrowser = await run('playwright_attach', () =>
      chromium.connectOverCDP(ws, {
        timeout: remaining(),
        // Do not let Playwright reset downloads, focus or media emulation of the
        // user's running default context. The pinned dependency supports this.
        noDefaults: true,
      }));
    const context = await run('context', async () => {
      remaining();
      const existing = cdpBrowser.contexts()[0];
      if (!existing) throw new Error('Console-owned browser context unavailable');
      return existing;
    });
    await run('context_setup', async () => {
      remaining();
      if (platform === 'linux') {
        context.setDefaultTimeout(10000);
        context.setDefaultNavigationTimeout(10000);
      }
      // No Browser.setDownloadBehavior command: noDefaults preserves browser preferences.
    });
    return { connectedBrowser: cdpBrowser, context };
  } catch (error) {
    if (cdpBrowser) {
      // A connected Playwright Browser closes only its connection, not Edge.
      // Do not wait indefinitely for a failed connection to drain.
      void cdpBrowser.close().catch(() => {});
    }
    const timeout = error?.name === 'TimeoutError' || error?.name === 'AbortError' ||
      /timeout|timed out|deadline/i.test(String(error?.message ?? ''));
    const status = error?.webStatus || (timeout ? 'WEB_CDP_ATTACH_TIMEOUT' : 'WEB_CDP_ATTACH_FAILED');
    // Playwright error strings may include live site URLs; never relay them.
    throw revisionError(status, 'Shared browser CDP attachment failed at ' + stage + '.', {
      stage, stage_timings_ms: timings, elapsed_ms: Math.round(performance.now() - started),
      timeout_ms: total, failure_kind: error?.webStatus ? 'identity' : timeout ? 'timeout' : 'error',
    });
  }
}
