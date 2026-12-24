// Explicit owner-side isolated CDP acceptance; not a native visibility proof.
// Never connect to a running browser, use a persisted profile, or disable sandbox.
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { readExactPageTargetId, findExactAttachedPage } from '../src/exact-target-lookup.js';

const browser = await chromium.launch({
  executablePath:'/opt/microsoft/msedge/msedge',
  headless:true, chromiumSandbox:true, timeout:10000,
  args:['--disable-background-networking','--no-first-run']
});
try {
  const context = await browser.newContext();
  const pages = [];
  for (let i=0;i<34;i++) pages.push(await context.newPage());
  const targetId=await readExactPageTargetId(pages[23]);
  assert.match(targetId,/^[a-f0-9]{32}$/i);
  let start=performance.now();
  assert.equal(await findExactAttachedPage(pages,targetId,pages[23]),pages[23]);
  const preferredMs=Math.round(performance.now()-start);
  start=performance.now();
  assert.equal(await findExactAttachedPage(pages,targetId,null),pages[23]);
  const scannedMs=Math.round(performance.now()-start);
  await pages[23].close();
  assert.equal(await findExactAttachedPage(context.pages(),targetId,null),null);
  console.log(JSON.stringify({
    status:'ISOLATED_REAL_EDGE_CDP_LOOKUP_PASS',tabs:34,preferredMs,scannedMs,
    native_visibility_authorized:false,production_mutation:false
  }));
} finally {
  await browser.close();
}
