import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectDormantExactTarget,requireRendererReady,restoreDormantExactTarget} from '../src/dormant-exact-target.js';
const targetId='A'.repeat(32),instance='/devtools/browser/fixture',url='https://example.com/test';
const e={host:'host',os:'linux',userId:1000,guiSessionId:'2',browserPid:123,processStartedAt:'42',profile:'/profile',display:':0',endpoint:'http://127.0.0.1:9224',browserInstance:instance,targetId,windowId:'0x1',cdpWindowId:10};
const proof={ok:true,cdp_ready:true,visibility_verified:true,user_interaction_ready:true,evidence:e};
function fixture(overrides={}){
 let navigations=0,committed=false;
 const read=async(port,path)=>{assert.equal(port,9224);return path==='/json/version'?{webSocketDebuggerUrl:'ws://127.0.0.1:9224'+instance}:[{type:'page',id:targetId,url,webSocketDebuggerUrl:'ws://127.0.0.1:9224/devtools/page/'+targetId}]};
 const command=async(socket,method)=>{if(method==='Page.getFrameTree')return{frameTree:{frame:{id:'frame1',url:committed?url:''}}};if(method==='Runtime.evaluate')return{result:{value:{blank:!committed,visible:true,focused:true,ready:'complete',empty:!committed}}};if(method==='Page.getNavigationHistory')return{currentIndex:0,entries:[{url:''}]};if(method==='Browser.getWindowForTarget')return{windowId:10};throw Error(method)};
 const navigate=async(socket,params)=>{assert.equal(socket,'ws://127.0.0.1:9224/devtools/page/'+targetId);assert.deepEqual(params,{url,frameId:'frame1'});navigations++;committed=true;return{frameId:'frame1',loaderId:'real'}};
 const options={proof,targetId,requestedUrl:url,read,command,navigate,inspect:async()=>proof,validate:u=>assert.equal(new URL(u).origin,'https://example.com'),pause:async()=>{},...overrides};
 return{options,count:()=>navigations,commit:()=>{committed=true}};
}
test('empty-frame placeholder detected and read-only attach fails promptly without navigation',async()=>{const f=fixture();assert(await inspectDormantExactTarget(f.options));await assert.rejects(requireRendererReady(f.options),e=>e.webStatus==='WEB_TARGET_RESTORE_REQUIRED');assert.equal(f.count(),0)});
test('explicit same URL exact restore navigates once only after fresh native proof',async()=>{const f=fixture();assert.equal(await restoreDormantExactTarget(f.options),true);assert.equal(f.count(),1);assert.equal(await inspectDormantExactTarget(f.options),null)});
test('ordinary established navigation is not intercepted',async()=>{const f=fixture();f.commit();assert.equal(await restoreDormantExactTarget(f.options),false);assert.equal(f.count(),0)});
test('different requested URL cannot trigger raw dormant navigation',async()=>{const f=fixture({requestedUrl:'https://example.com/other'});await assert.rejects(restoreDormantExactTarget(f.options),e=>e.webStatus==='WEB_TARGET_RESTORE_REQUIRED');assert.equal(f.count(),0)});
test('background proof not authorized for navigation',async()=>{const f=fixture({proof:{...proof,visibility_verified:false}});await assert.rejects(restoreDormantExactTarget(f.options),e=>e.webStatus==='WEB_TARGET_STALE');assert.equal(f.count(),0)});
test('native window drift rejected',async()=>{const f=fixture({inspect:async()=>({...proof,evidence:{...e,windowId:'0x2'}})});await assert.rejects(restoreDormantExactTarget(f.options),e=>e.webStatus==='WEB_TARGET_STALE');assert.equal(f.count(),0)});
test('foreign target socket and duplicate IDs rejected',async()=>{for(const list of [[{type:'page',id:targetId,url,webSocketDebuggerUrl:'ws://127.0.0.1:9223/devtools/page/'+targetId}],Array(2).fill({type:'page',id:targetId,url,webSocketDebuggerUrl:'ws://127.0.0.1:9224/devtools/page/'+targetId})]){const f=fixture({read:async(_port,path)=>path==='/json/version'?{webSocketDebuggerUrl:'ws://127.0.0.1:9224'+instance}:list});await assert.rejects(restoreDormantExactTarget(f.options),e=>e.webStatus==='WEB_TARGET_STALE');assert.equal(f.count(),0)}});
test('policy denies before probing or navigating',async()=>{const f=fixture({validate:()=>{throw Error('POLICY_DENIED')}});await assert.rejects(restoreDormantExactTarget(f.options),/POLICY_DENIED/);assert.equal(f.count(),0)});
test('navigation timeout marks attempted and never replays',async()=>{let attempts=0;const f=fixture({navigate:async()=>{attempts++;throw Error('timeout')}});await assert.rejects(restoreDormantExactTarget(f.options),e=>e.webStatus==='WEB_TARGET_RESTORE_OUTCOME_UNKNOWN'&&e.mutationAttempted===true);assert.equal(attempts,1)});
test('navigation acknowledged but no committed renderer remains uncertain',async()=>{let attempts=0;const f=fixture({navigate:async()=>{attempts++;return{frameId:'frame1'}}});await assert.rejects(restoreDormantExactTarget(f.options),e=>e.webStatus==='WEB_TARGET_RESTORE_OUTCOME_UNKNOWN'&&e.evidence.stage==='renderer_commit');assert.equal(attempts,1)});
test('nonempty placeholder never receives raw navigation',async()=>{const f=fixture({command:async(_s,m)=>m==='Page.getFrameTree'?{frameTree:{frame:{id:'f',url:''}}}:{result:{value:{blank:true,ready:'complete',empty:false}}}});assert.equal(await restoreDormantExactTarget(f.options),false);assert.equal(f.count(),0)});

