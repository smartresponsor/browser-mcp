import test from 'node:test';
import assert from 'node:assert/strict';
import {exactTargetWireCommand,exactTargetEventAllowed} from '../src/exact-target-transport.js';
import {attachSharedBrowser} from '../src/shared-cdp-attach.js';
const id='A'.repeat(32),other='B'.repeat(32),instance='/devtools/browser/a',endpoint='http://127.0.0.1:9224';
test('replace only initial root auto-attach with actual flat exact CDP attach',()=>{
  const state={initialized:false};
  const cmd={id:14,method:'Target.setAutoAttach',params:{autoAttach:true,waitForDebuggerOnStart:true,flatten:true}};
  assert.deepEqual(exactTargetWireCommand(cmd,id,state),{id:14,method:'Target.attachToTarget',params:{targetId:id,flatten:true}});
  assert.throws(()=>exactTargetWireCommand(cmd,id,state));
  const nested={...cmd,sessionId:'page'};assert.equal(exactTargetWireCommand(nested,id,state),nested);
});
test('exact transport refuses unrelated target identity and inventory mutations',()=>{
  for(const method of ['Target.attachToTarget','Target.activateTarget','Target.getTargetInfo','Browser.getWindowForTarget'])
    assert.throws(()=>exactTargetWireCommand({id:1,method,params:{targetId:other}},id,{}));
  for(const method of ['Target.createTarget','Target.closeTarget','Browser.close','Target.createBrowserContext','Target.disposeBrowserContext'])
    assert.throws(()=>exactTargetWireCommand({id:1,method,params:{targetId:id}},id,{}));
  assert.doesNotThrow(()=>exactTargetWireCommand({id:1,method:'Target.attachToTarget',params:{targetId:id},sessionId:'browser'},id,{}));
});
test('real target events accept only exact page, browser session and its descendant renderer',()=>{
 const map=new Map();
 const evt=(session,tid,type,parent)=>({method:'Target.attachedToTarget',sessionId:parent,params:{sessionId:session,targetInfo:{targetId:tid,type}}});
 assert.ok(exactTargetEventAllowed(evt('p',id,'page'),id,map));
 assert.ok(exactTargetEventAllowed(evt('b',other,'browser'),id,map));
 assert.ok(exactTargetEventAllowed(evt('iframe',other,'iframe','p'),id,map));
 assert.ok(exactTargetEventAllowed(evt('exact2',id,'page','b'),id,map));
 assert.equal(exactTargetEventAllowed(evt('wrong',other,'page','b'),id,map),false);
 assert.equal(exactTargetEventAllowed(evt('wrongchild',other,'worker','unknown'),id,map),false);
});
test('exact mode requires browser instance and returns only verified target',async()=>{
 const page={isClosed:()=>false},context={pages:()=>[page],setDefaultTimeout(){},setDefaultNavigationTimeout(){}};
 const transport={violated:false,close(){}},browser={contexts:()=>[context],close:async()=>{}};
 const args={endpoint,expectedInstance:instance,exactTargetId:id,timeoutMs:1000,
   fetchVersion:async()=>({ok:true,json:async()=>({webSocketDebuggerUrl:'ws://127.0.0.1:9224'+instance})}),
   openExactTransport:async(ws,target)=>{assert.equal(target,id);return transport},
   readTargetId:async()=>id,chromium:{connectOverCDP:async(t,o)=>{assert.equal(t,transport);assert.equal(o.noDefaults,true);return browser}}};
 assert.deepEqual(await attachSharedBrowser(args),{connectedBrowser:browser,context,exactTargetId:id,browserInstance:instance});
 await assert.rejects(attachSharedBrowser({...args,expectedInstance:undefined}),e=>e.webStatus==='WEB_TARGET_STALE');
 await assert.rejects(attachSharedBrowser({...args,readTargetId:async()=>other}),e=>e.webStatus==='WEB_TARGET_STALE'&&e.evidence.stage==='exact_target');
});
