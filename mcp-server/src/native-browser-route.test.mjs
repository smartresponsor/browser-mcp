import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {createDomainServer,createHttp} from './console-consumer-service.mjs';
import {createWebCoreDomainToolDefinitions} from './web-domain-tool-definitions.js';
const site={siteId:'fixture',hostname:'fixture',consoleEndpoint:'http://127.0.0.1:50000/mcp',consoleToken:'a'.repeat(64),ingressToken:'b'.repeat(64),nativeNodes:['career'],fixtureTestNode:'desktop'};
let calls=[];
const connector=async(_endpoint,_token,fixture,native)=>{assert.equal(fixture,true);assert.equal(native,true);return {health:{pid:1},artifactImport:true,close:async()=>{},invoke:async(name,args)=>{calls.push({name,args});return {ok:false,status:'WEB_APPROVAL_REQUIRED',node_id:args.nodeId,native_console:true,mutation_attempted:false,automatic_retry_allowed:false};}}};
const s=createDomainServer(site,connector),[a,b]=InMemoryTransport.createLinkedPair(),c=new Client({name:'test',version:'1'});
await s.connect(a);await c.connect(b);
try{
 const names=(await c.listTools()).tools.map(t=>t.name);
 const defs=createWebCoreDomainToolDefinitions();
 assert.equal(names.length,24);assert.ok(names.includes("web.artifact.import"));for(const d of defs)assert.ok(names.includes(d.canonicalName));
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
 const artifact={nodeId:'career',approved:true,approvalText:'IMPORT',filename:'fixture.pdf',encoded:Buffer.from('%PDF-1.4\nfixture').toString('base64'),expectedSha256:'a'.repeat(64)};
 const imp=await c.callTool({name:'web.artifact.import',arguments:artifact});
 assert.equal(imp.structuredContent.status,'WEB_APPROVAL_REQUIRED');
 assert.deepEqual(calls.at(-1),{name:'write.web.artifact.import',args:artifact});
 const prev=calls.length;
 const impCross=await c.callTool({name:'web.artifact.import',arguments:{...artifact,nodeId:'outreach'}});
 assert.equal(impCross.structuredContent.status,'BROWSER_NATIVE_NODE_DENIED');
 const bad=await c.callTool({name:'web.artifact.import',arguments:{...artifact,approved:false}});
 assert.equal(bad.isError,true);assert.equal(calls.length,prev);


}finally{await c.close();await s.close();}
const loop=createDomainServer(site,connector,'loop-fixture'),[la,lb]=InMemoryTransport.createLinkedPair(),lc=new Client({name:'test-loop',version:'1'});
await loop.connect(la);await lc.connect(lb);
try{assert.equal((await lc.listTools()).tools.length,3);}finally{await lc.close();await loop.close();}
console.log('BROWSER_NATIVE_WEB_PROJECTION_NODE_SCOPED_PASS');


const http=createHttp({...site,consoleEndpoint:'http://127.0.0.1:61001/mcp'});
await new Promise(r=>http.listen(0,'127.0.0.1',r));
try{
 const endpoint='http://127.0.0.1:'+http.address().port+'/mcp';
 const headers={authorization:'Bearer '+site.ingressToken,'content-type':'application/json',accept:'application/json, text/event-stream'};
 const artifact={nodeId:'career',approved:true,approvalText:'IMPORT',filename:'fixture.pdf',encoded:Buffer.alloc(100000,32).toString('base64'),expectedSha256:'a'.repeat(64)};
 const payload=args=>JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:args});
 const tooLarge=await fetch(endpoint,{method:'POST',headers,body:payload({name:'web.form.fill',arguments:artifact})});
 assert.equal(tooLarge.status,413);
 const admitted=await fetch(endpoint,{method:'POST',headers,body:payload({name:'web.artifact.import',arguments:artifact})});
 assert.notEqual(admitted.status,413);
 await admitted.text();
 const unauth=await fetch(endpoint,{method:'POST',headers:{...headers,authorization:'Bearer '+'c'.repeat(64)},body:payload({name:'web.artifact.import',arguments:artifact})});
 assert.equal(unauth.status,401);
}finally{await new Promise(r=>http.close(r));}
console.log('BROWSER_ARTIFACT_ONLY_LARGE_BODY_PASS');
