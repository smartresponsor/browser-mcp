import test from 'node:test';
import assert from 'node:assert/strict';
import { collectLegacyFrameDom,uniqueNestedNavigation,boundedInlineScreenshot } from '../src/legacy-frame-dom.js';
const origin='https://example.test';
const visible=()=>({isConnected:true,getBoundingClientRect:()=>({width:100,height:100}),tagName:'FRAME'});
function doc(text,children=[],o=origin){return {body:{innerText:text},defaultView:{location:{origin:o},getComputedStyle:()=>({display:'block',visibility:'visible'})},querySelectorAll:s=>s==='frame,iframe'?children:[]};}
function frame(d,hide=false){return {...visible(),contentDocument:d,getBoundingClientRect:()=>({width:hide?0:100,height:100})};}
test('nested same-origin frameset text, excluding cross origin and hidden frames',()=>{
 globalThis.location={origin};const main=doc('',[frame(doc('menu',[frame(doc('System Summary'))])),frame(doc('private other site',[],'https://other.test')),frame(doc('hidden text'),true)]);
 globalThis.document=main;const r=collectLegacyFrameDom({details:false});assert.equal(r.text,'menu System Summary');assert.deepEqual(r.frames.map(f=>f.framePath),[[0],[0,0]]);
});
test('bounds and root compatibility',()=>{
 globalThis.location={origin};globalThis.document=doc('a'.repeat(20000),[frame(doc('b'))]);assert.equal(collectLegacyFrameDom({details:false}).text.length,16000);
});
function fx(text,options={}){
 const item={isVisible:async()=>true,isEnabled:async()=>true,evaluate:async()=>({tag:'a',type:'',text,formOwned:options.formOwned??false})};
 return {url:()=>options.url??origin+'/frame',frameElement:async()=>({isVisible:async()=>!options.hidden,dispose:async()=>{}}),parentFrame:()=>options.parent,locator:()=>({filter:()=>({count:async()=>1,nth:()=>item})}),item};
}
test('exact unique visible same-origin nonfinal navigation only',async()=>{
 const root={url:()=>origin};let guardCalls=0;
 const good=fx('Launch Virtual Console',{parent:root}), cross=fx('Launch Virtual Console',{parent:root,url:'https://other.test/frame'}), hidden=fx('Launch Virtual Console',{parent:root,hidden:true});
 const target={url:()=>origin,mainFrame:()=>root,frames:()=>[root,good,cross,hidden]};
 assert.equal(await uniqueNestedNavigation(target,'Launch Virtual Console',async()=>{guardCalls++},()=>false),good.item);
 assert.equal(guardCalls,1);
 target.frames=()=>[root,good,fx('Launch Virtual Console',{parent:root})];assert.equal(await uniqueNestedNavigation(target,'Launch Virtual Console',async()=>{},()=>false),null);
 target.frames=()=>[root,fx('Power off',{parent:root})];assert.equal(await uniqueNestedNavigation(target,'Power off',async()=>{},()=>false),null);
 target.frames=()=>[root,fx('Continue',{parent:root,formOwned:true})];assert.equal(await uniqueNestedNavigation(target,'Continue',async()=>{},()=>false),null);
});

test('inline screenshot enforces exact identity, JPEG format and byte cap',async()=>{
 const id='A'.repeat(32);let shots=0;
 const target={isClosed:()=>false,screenshot:async()=>{shots++;return shots===1?Buffer.concat([Buffer.from([255,216,255]),Buffer.alloc(130*1024)]):Buffer.from([255,216,255,1,2]);}};
 assert.equal(await boundedInlineScreenshot(target,id,async()=>('B'.repeat(32))),null);assert.equal(shots,0);
 const result=await boundedInlineScreenshot(target,id,async()=>id);assert.equal(result.bytes,5);assert.equal(result.mimeType,'image/jpeg');assert.equal(shots,2);
 const wrong={isClosed:()=>false,screenshot:async()=>Buffer.from('not jpeg')};
 await assert.rejects(()=>boundedInlineScreenshot(wrong,id,async()=>id),/WEB_SCREENSHOT_FORMAT_INVALID/);
});
