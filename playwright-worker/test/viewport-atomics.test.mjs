import assert from 'node:assert/strict';
import test from 'node:test';
import {chromium} from '@playwright/test';
import {parseScrollRequest,observeViewport,inspectElementGeometry} from '../src/viewport-atomics.js';

test('bounded scroll request requires complete exact revisions',()=>{
  const valid={expectedTargetId:'a'.repeat(32),expectedPageRevision:'b'.repeat(64),expectedFormRevision:'c'.repeat(64),direction:'down'};
  assert.deepEqual(parseScrollRequest(valid),{direction:'down',amount:600,selector:undefined});
  for(const patch of [{expectedTargetId:'x'},{expectedPageRevision:undefined},{expectedFormRevision:undefined},{direction:'click'},{amount:0},{amount:2001},{amount:1.5},{direction:'top',amount:5},{selector:''}])
    assert.equal(parseScrollRequest({...valid,...patch}),null);
});
test('isolated Edge: scroll both directions, boundaries, unique container, and overlay diagnosis without clicks',async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:900,height:600}});
    await page.setContent('<style>body{height:2400px;margin:0} #panel{width:220px;height:120px;overflow:auto} #inside{height:800px;width:800px} #target{position:fixed;top:200px;left:100px;width:130px;height:40px} #overlay{position:fixed;top:180px;left:80px;width:200px;height:90px;z-index:9;background:white}</style><div id="panel"><div id="inside"></div></div><button id="target" onclick="window.clicked=true">Target</button><div id="overlay" role="dialog"></div><div class="dup"></div><div class="dup"></div><div id="low" style="position:absolute;top:2100px">Low</div>');
    const before=await page.evaluate(observeViewport,{});
    assert.equal(before.viewport.top,0);
    assert.ok(before.viewport.maxTop>1000);
    let r=await page.evaluate(observeViewport,{direction:'down',amount:250});
    assert.equal(r.status,'WEB_SCROLL_VERIFIED');assert.equal(r.delta,250);
    r=await page.evaluate(observeViewport,{direction:'up',amount:150});
    assert.equal(r.delta,-150);
    r=await page.evaluate(observeViewport,{direction:'bottom',amount:600});assert.equal(r.after.top,r.after.maxTop);
    r=await page.evaluate(observeViewport,{direction:'down',amount:500});assert.equal(r.status,'WEB_SCROLL_BOUNDARY');assert.equal(r.mutation_attempted,false);
    r=await page.evaluate(observeViewport,{direction:'top',amount:600});assert.equal(r.after.top,0);
    r=await page.evaluate(observeViewport,{selector:'#panel',direction:'down',amount:200});assert.equal(r.delta,200);
    r=await page.evaluate(observeViewport,{selector:'#panel',direction:'right',amount:150});assert.equal(r.delta,150);
    r=await page.evaluate(observeViewport,{selector:'#panel',direction:'left',amount:80});assert.equal(r.delta,-80);
    assert.equal((await page.evaluate(observeViewport,{})).viewport.top,0);
    for(const [selector,status] of [['.dup','WEB_FIELD_AMBIGUOUS'],['#absent','WEB_FIELD_NOT_FOUND'],['[','WEB_SELECTOR_INVALID']]){
      assert.equal((await page.evaluate(observeViewport,{selector,direction:'down',amount:10})).status,status);
      assert.equal((await page.evaluate(inspectElementGeometry,{selector})).status,status);
    }
    r=await page.evaluate(inspectElementGeometry,{selector:'#target'});assert.equal(r.reason,'COVERED');assert.equal(r.blocker.role,'dialog');
    r=await page.evaluate(inspectElementGeometry,{selector:'#low'});assert.equal(r.reason,'OUTSIDE_VIEWPORT');
    await page.locator('#overlay').evaluate(n=>n.remove());
    r=await page.evaluate(inspectElementGeometry,{selector:'#target'});assert.equal(r.reason,'CENTER_HIT');
    assert.equal(await page.evaluate(()=>window.clicked),undefined);
  }finally{await browser.close();}
});
