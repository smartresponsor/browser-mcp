import test from 'node:test';
import assert from 'node:assert/strict';
import { collectLegacyFrameDom,uniqueNestedNavigation } from '../src/legacy-frame-dom.js';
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
