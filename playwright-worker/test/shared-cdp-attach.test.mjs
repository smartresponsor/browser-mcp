import test from 'node:test';
import assert from 'node:assert/strict';
import { attachSharedBrowser } from '../src/shared-cdp-attach.js';
const endpoint = 'http://127.0.0.1:9224';
const instance = '/devtools/browser/test-instance';
const expectedWs = 'ws://127.0.0.1:9224' + instance;
function fixture(overrides = {}) {
  const calls = [];
  const context = {setDefaultTimeout: t => calls.push(['default',t]),setDefaultNavigationTimeout: t => calls.push(['navigation',t])};
  const browser = {contexts: () => [context],close: async () => calls.push('disconnect')};
  const config = {
    endpoint, expectedInstance:instance, platform:'linux', timeoutMs:1000,
    fetchVersion: async (url, options) => { assert.equal(url,endpoint+'/json/version'); assert.equal(options.redirect,'error'); return {ok:true,json:async()=>({webSocketDebuggerUrl:expectedWs})}; },
    probe: async (ws, t) => { assert.equal(ws,expectedWs); assert.ok(t<=1000); calls.push('websocket'); },
    chromium: {connectOverCDP: async (ws, options) => { assert.equal(ws,expectedWs); assert.equal(options.noDefaults,true); assert.ok(options.timeout<=1000); calls.push('attach'); return browser; }},
    ...overrides,
  };
  return {config,calls,context,browser};
}
test('existing context uses noDefaults and never sends a download or focus override', async()=>{
  const {config,calls,context,browser}=fixture();
  assert.deepEqual(await attachSharedBrowser(config),{connectedBrowser:browser,context});
  assert.deepEqual(calls,['websocket','attach',['default',10000],['navigation',10000]]);
});
test('version failure is typed without endpoint fallback',async()=>{
  const {config,calls}=fixture({fetchVersion:async()=>{throw new Error('private-url');}});
  await assert.rejects(attachSharedBrowser(config),e=>e.webStatus==='WEB_CDP_ATTACH_FAILED'&&e.evidence.stage==='version'&&!e.message.includes('private-url'));
  assert.deepEqual(calls,[]);
});
test('reject changed browser instance and redirected/foreign endpoints before websocket',async()=>{
  for(const ws of ['ws://127.0.0.1:9224/devtools/browser/other','ws://127.0.0.1:9999'+instance,'ws://example.com:9224'+instance]) {
    const {config,calls}=fixture({fetchVersion:async()=>({ok:true,json:async()=>({webSocketDebuggerUrl:ws})})});
    await assert.rejects(attachSharedBrowser(config),e=>e.webStatus==='WEB_TARGET_STALE'&&e.evidence.stage==='version');
    assert.deepEqual(calls,[]);
  }
});
test('websocket timeout and Playwright attach timeout remain distinguishable',async()=>{
  for(const stage of ['websocket','playwright_attach']) {
    const timeout=async()=>{throw new DOMException('timeout','TimeoutError');};
    const {config}=fixture(stage==='websocket'?{probe:timeout}:{chromium:{connectOverCDP:timeout}});
    await assert.rejects(attachSharedBrowser(config),e=>e.webStatus==='WEB_CDP_ATTACH_TIMEOUT'&&e.evidence.stage===stage&&e.evidence.failure_kind==='timeout');
  }
});
test('missing context disconnects only the new connection',async()=>{
  const {config,browser,calls}=fixture();
  browser.contexts=()=>[];
  await assert.rejects(attachSharedBrowser(config),e=>e.evidence.stage==='context');
  assert.ok(calls.includes('disconnect'));
});
test('context setup failures are not reported as connect failures',async()=>{
  const {config,context,calls}=fixture();
  context.setDefaultTimeout=()=>{throw new Error('setup failed');};
  await assert.rejects(attachSharedBrowser(config),e=>e.evidence.stage==='context_setup');
  assert.ok(calls.includes('disconnect'));
});
