import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {createDomainServer} from './console-consumer-service.mjs';
import {createWebCoreDomainToolDefinitions} from './web-domain-tool-definitions.js';
const site={siteId:'fixture',hostname:'fixture',consoleEndpoint:'http://127.0.0.1:50000/mcp',consoleToken:'a'.repeat(64),ingressToken:'b'.repeat(64),nativeNodes:['career'],fixtureTestNode:'desktop'};
let calls=[];
const connector=async(_endpoint,_token,fixture,native)=>{assert.equal(fixture,true);assert.equal(native,true);return {health:{pid:1},close:async()=>{},invoke:async(name,args)=>{calls.push({name,args});return {ok:false,status:'WEB_APPROVAL_REQUIRED',node_id:args.nodeId,native_console:true,mutation_attempted:false,automatic_retry_allowed:false};}}};
const s=createDomainServer(site,connector),[a,b]=InMemoryTransport.createLinkedPair(),c=new Client({name:'test',version:'1'});
await s.connect(a);await c.connect(b);
try{
 const names=(await c.listTools()).tools.map(t=>t.name);
 const defs=createWebCoreDomainToolDefinitions();
 assert.equal(names.length,23);for(const d of defs)assert.ok(names.includes(d.canonicalName));
 const r=await c.callTool({name:'web.form.fill',arguments:{nodeId:'outreach',approved:false,approvalText:'',fields:[]}});
 assert.equal(r.structuredContent.status,'BROWSER_NATIVE_NODE_DENIED');assert.equal(calls.length,0);
 const rr=await c.callTool({name:'web.form.fill',arguments:{nodeId:'career',approved:false,approvalText:'',fields:[]}});
 assert.equal(rr.structuredContent.status,'WEB_APPROVAL_REQUIRED');
 assert.deepEqual(calls[0],{name:'write.web.form.fill',args:{nodeId:'career',browserSession:'visible',approved:false,approvalText:'',fields:[]}});
 const wrong=await c.callTool({name:'web.form.fill',arguments:{nodeId:'career',browserSession:'isolated',approved:false,approvalText:'',fields:[]}});
 assert.equal(wrong.isError,true);assert.equal(calls.length,1);
 const viewport={nodeId:'career',targetId:'a'.repeat(32)};
 const scroll={nodeId:'career',expectedTargetId:'a'.repeat(32),expectedPageRevision:'b'.repeat(64),expectedFormRevision:'c'.repeat(64),direction:'down',amount:200};
 for(const [name,args,atomic] of [
  ['web.page.viewport',viewport,'read_.web.page.viewport'],
  ['web.page.element.inspect',{...viewport,selector:'#x'},'read_.web.page.element.inspect'],
  ['web.page.scroll',scroll,'write.web.page.scroll']]){
   const result=await c.callTool({name,arguments:args});
   assert.equal(result.structuredContent.status,'WEB_APPROVAL_REQUIRED');
   assert.deepEqual(calls.at(-1),{name:atomic,args:{...args,browserSession:'visible'}});
 }
 const count=calls.length;
 const malformed=await c.callTool({name:'web.page.scroll',arguments:{...scroll,expectedPageRevision:undefined}});
 assert.equal(malformed.isError,true);
 const cross=await c.callTool({name:'web.page.scroll',arguments:{...scroll,nodeId:'outreach'}});
 assert.equal(cross.structuredContent.status,'BROWSER_NATIVE_NODE_DENIED');
 assert.equal(calls.length,count);

}finally{await c.close();await s.close();}
const loop=createDomainServer(site,connector,'loop-fixture'),[la,lb]=InMemoryTransport.createLinkedPair(),lc=new Client({name:'test-loop',version:'1'});
await loop.connect(la);await lc.connect(lb);
try{assert.equal((await lc.listTools()).tools.length,3);}finally{await lc.close();await loop.close();}
console.log('BROWSER_NATIVE_WEB_PROJECTION_NODE_SCOPED_PASS');

