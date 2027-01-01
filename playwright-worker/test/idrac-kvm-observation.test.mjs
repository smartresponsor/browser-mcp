import test from 'node:test';import assert from 'node:assert/strict';import {EventEmitter} from 'node:events';
import {isIdracLaunch,kvmSocketMatches,classifyKvmLog,classifyKvmObservation,observeIdracKvmLaunch,recentKvmDiagnostic,exactCdpKvmPopups,inspectExactKvmViewer} from '../src/idrac-kvm-observation.js';
const origin='https://192.0.2.11',A='A'.repeat(32),B='B'.repeat(32);
test('scope is exact iDRAC8 Launch and same-host secure remote presence only',()=>{
 const x={text:'Launch',selector:'',nth:0,title:'idrac-TEST - iDRAC8 - Summary',url:origin};
 assert.equal(isIdracLaunch(x),true);for(const p of [{text:'Refresh'},{nth:1},{selector:'#other'},{title:'other Launch'},{url:'http://192.0.2.11'}])assert.equal(isIdracLaunch({...x,...p}),false);
 assert.equal(kvmSocketMatches('wss://192.0.2.11:5900/path?secret=X',origin),true);
 for(const u of ['ws://192.0.2.11:5900','wss://192.0.2.12:5900','wss://192.0.2.11:443','wss://user@192.0.2.11:5900'])assert.equal(kvmSocketMatches(u,origin),false);
});
test('certificate/close statuses do not assert video and log contents are not retained',()=>{
 const categories=classifyKvmLog(['Load Dialog for certificate acceptance ... TOKEN_SECRETVALUE','close websocket connections','timeout:12']);
 assert.deepEqual(categories,['CERT_DIALOG','WS_CLOSE','TIMEOUT']);assert.ok(!JSON.stringify(categories).includes('TOKEN'));
 assert.equal(classifyKvmObservation({handshake:null,frames:0,canvas:{visible:true,nonUniform:false},categories,closed:true}),'WEB_KVM_CERTIFICATE_FLOW_OBSERVED');
 assert.equal(classifyKvmObservation({handshake:101,frames:3,canvas:{visible:true,nonUniform:false},categories:[],closed:false}),'WEB_KVM_TRANSPORT_OBSERVED_VIDEO_UNVERIFIED');
 assert.equal(classifyKvmObservation({handshake:101,frames:3,canvas:{visible:true,nonUniform:true},categories:[],closed:false}),'WEB_KVM_VIDEO_FRAME_OBSERVED');assert.equal(classifyKvmObservation({handshake:101,frames:3,canvas:{visible:true,nonUniform:true},categories:[],closed:true}),'WEB_KVM_WEBSOCKET_CLOSED');
});
function fixture(){const session=new EventEmitter();session.send=async()=>{};session.detach=async()=>{session.detached=true};
 const ctx={pages:()=>[opener],newCDPSession:async()=>session};const opener=new EventEmitter();Object.assign(opener,{url:()=>origin+'/summary',context:()=>ctx,isClosed:()=>false,id:A});
 const child=(url=origin+'/viewer',id=B,parent=opener)=>Object.assign(new EventEmitter(),{url:()=>url,context:()=>ctx,isClosed:()=>false,id,opener:async()=>parent,title:async()=>'idrac-TEST, PowerEdge R730xd, User: root',evaluate:async()=>({visible:true,nonUniform:true})});
 return {session,opener,child};
}
test('exact popup captures handshake and frame counts and exposes bounded receipt for viewer only',async()=>{
 const {session,opener,child}=fixture(),v=child(),observer=await observeIdracKvmLaunch(opener,async p=>p.id);
 await observer.ready;opener.emit('popup',v);await new Promise(r=>setImmediate(r));
 session.emit('Network.webSocketCreated',{requestId:'x',url:'wss://192.0.2.11:5900/secret?token=X'});
 session.emit('Network.webSocketHandshakeResponseReceived',{requestId:'x',response:{status:101,headers:{cookie:'secret'}}});
 session.emit('Network.webSocketFrameReceived',{requestId:'x',response:{payloadData:'SECRET'}});const got=await observer.finish({timeoutMs:0});
 assert.equal(got.status,'WEB_KVM_VIDEO_FRAME_OBSERVED');assert.equal(got.framesReceived,1);assert.equal(got.targetId,B);assert.ok(!JSON.stringify(got).includes('SECRET'));assert.deepEqual(recentKvmDiagnostic(v,B,origin),got);
 assert.equal(recentKvmDiagnostic(v,A,origin),undefined);assert.equal(recentKvmDiagnostic(opener,B,origin),undefined);
 await observer.dispose();assert.equal(opener.listenerCount('popup'),0);assert.equal(session.detached,true);
});
test('foreign popup never attaches and closed certificate flow does not report ready',async()=>{
 const {session,opener,child}=fixture(),obs=await observeIdracKvmLaunch(opener,async p=>p.id);await obs.ready;
 opener.emit('popup',child('https://other.invalid/viewer'));await new Promise(r=>setImmediate(r));assert.equal((await obs.finish({timeoutMs:0})).status,'WEB_KVM_VIEWER_UNVERIFIED');await obs.dispose();
 const f=fixture(),o=await observeIdracKvmLaunch(f.opener,async p=>p.id);await o.ready;f.opener.emit('popup',f.child());await new Promise(r=>setImmediate(r));
 f.session.emit('Runtime.consoleAPICalled',{args:[{value:'Load Dialog for certificate acceptance'},{value:'close websocket connections'}]});
 const q=await o.finish({timeoutMs:0});assert.equal(q.status,'WEB_KVM_CERTIFICATE_FLOW_OBSERVED');assert.equal(q.videoVerified,false);await o.dispose();
});

test('CDP ownership accepts nested-frame popup only in exact browser context and excludes baseline',()=>{
 const snapshot={openerId:A,frameIds:new Set(['nested-frame']),browserContextId:'ctx',baseline:new Set([A]),origin};
 const p={type:'page',targetId:B,openerFrameId:'nested-frame',browserContextId:'ctx',url:origin+'/viewer'};
 assert.deepEqual(exactCdpKvmPopups([p],snapshot),[p]);
 for(const patch of [{openerFrameId:'other'},{openerId:'C'.repeat(32)},{browserContextId:'other'},{url:'https://other.invalid'},{targetId:A}])assert.equal(exactCdpKvmPopups([{...p,...patch}],snapshot).length,0);
});
test('browser CDP target ownership finds a popup without Playwright opener event',async()=>{
 const b=new EventEmitter(),pSession=new EventEmitter(),vSession=new EventEmitter(),ctx=new EventEmitter(),opener=new EventEmitter(),viewer=new EventEmitter();
 const info={type:'page',targetId:A,browserContextId:'ctx',url:origin+'/summary'};
 const child={type:'page',targetId:B,openerFrameId:'nested-frame',browserContextId:'ctx',url:origin+'/viewer'};
 let current=[info],pages=[opener];
 b.send=async(method)=>method==='Target.getTargetInfo'?{targetInfo:info}:method==='Target.getTargets'?{targetInfos:current}:{};
 b.detach=async()=>{};pSession.send=async()=>({frameTree:{frame:{id:'root'},childFrames:[{frame:{id:'nested-frame'}}]}});pSession.detach=async()=>{};
 vSession.send=async()=>{};vSession.detach=async()=>{};
 Object.assign(ctx,{browser:()=>({newBrowserCDPSession:async()=>b}),pages:()=>pages,newCDPSession:async p=>p===opener?pSession:vSession});
 Object.assign(opener,{id:A,url:()=>info.url,context:()=>ctx,isClosed:()=>false});
 Object.assign(viewer,{id:B,url:()=>child.url,context:()=>ctx,isClosed:()=>false,opener:async()=>null,title:async()=>'idrac-TEST, PowerEdge R730xd, User: root',evaluate:async()=>({visible:true,nonUniform:true})});
 const o=await observeIdracKvmLaunch(opener,async p=>p.id);await o.ready;
 current=[info,child];pages=[opener,viewer];b.emit('Target.targetCreated',{targetInfo:child});await new Promise(r=>setImmediate(r));
 vSession.emit('Runtime.consoleAPICalled',{args:[{value:'Load Dialog for certificate acceptance'},{value:'close websocket connections'}]});
 const got=await o.finish({timeoutMs:0});assert.equal(got.source,'cdp-popup');assert.equal(got.targetId,B);assert.equal(got.status,'WEB_KVM_CERTIFICATE_FLOW_OBSERVED');await o.dispose();
});

test('exact viewer buffered diagnostic cannot assert live video based on historical logs',async()=>{
 const s=new EventEmitter();s.detach=async()=>{};s.send=async m=>{if(m==='Target.getTargetInfo')return {targetInfo:{targetId:B,url:origin+'/viewer'}};if(m==='Runtime.enable')s.emit('Runtime.consoleAPICalled',{args:[{value:'Load Dialog for certificate acceptance'},{value:'close websocket connections SECRET'}]});return {}};
 const page={url:()=>origin+'/viewer',isClosed:()=>false,context:()=>({newCDPSession:async()=>s}),evaluate:async()=>({visible:true,nonUniform:true})};
 const r=await inspectExactKvmViewer(page,{targetId:B,title:'idrac-TEST, PowerEdge R730xd, User: root',url:origin+'/viewer'});
 assert.equal(r.status,'WEB_KVM_CERTIFICATE_FLOW_OBSERVED');assert.equal(r.videoVerified,false);assert.equal(r.framesReceived,null);assert.ok(!JSON.stringify(r).includes('SECRET'));
 const mismatch=await inspectExactKvmViewer(page,{targetId:A,title:'idrac-TEST, PowerEdge R730xd, User: root',url:origin+'/viewer'});assert.equal(mismatch,undefined);
});
