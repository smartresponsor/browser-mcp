import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,realpath} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {connectConsole,createDomainServer,createHttp,validateConsoleEndpoint,consoleAtomicReads} from './console-consumer-service.mjs';
const token=()=>randomBytes(32).toString('hex'),target='a'.repeat(32),site={siteId:'fixture',hostname:'fixture',consoleEndpoint:'http://127.0.0.1:50000/mcp',consoleToken:token(),ingressToken:token()};
for(const x of ['http://127.0.0.1:3337/mcp','http://127.0.0.1:3336/mcp','http://127.0.0.1:50000/mcp?x=1','http://localhost:50000/mcp','https://127.0.0.1:50000/mcp'])assert.throws(()=>validateConsoleEndpoint(x));
async function fixture(drift=false){
 const invoked=[];
 const s=createDomainServer(site,async()=>({health:{pid:123},close:async()=>{},invoke:async(name,args)=>{
   invoked.push(name);assert.deepEqual(args,{targetId:target,browserSession:'visible'});
   const dom=name.endsWith('.dom');
   return {ok:true,targetId:target,captureView:dom?'dom':'form',pageRevision:!dom&&drift?'changed':'revision',formRevision:'f1'};
 }}));
 const [a,b]=InMemoryTransport.createLinkedPair();
 const c=new Client({name:'test',version:'1'});
 await s.connect(a);await c.connect(b);
 try{
  assert.deepEqual((await c.listTools()).tools.map(t=>t.name),['read_.browser.domain.status','read_.browser.domain.inspect']);
  const result=(await c.callTool({name:'read_.browser.domain.inspect',arguments:{targetId:target,browserSession:'visible'}})).structuredContent;
  assert.equal(result.ok,!drift);assert.equal(result.mutation_attempted,false);
  assert.deepEqual(invoked,['read_.web.page.capture.dom','read_.web.page.capture.form']);
 }finally{await c.close();await s.close();}
}
await fixture();await fixture(true);
const fixtureCalls=[];
const fixtureServer=createDomainServer({...site,fixtureTestNode:'desktop'},async(_endpoint,_token,enabled)=>{
 assert.equal(enabled,true);return {health:{pid:123},close:async()=>{},invoke:async(name,args)=>{
 fixtureCalls.push({name,args});return {ok:true,status:'NODE_FIXTURE_STEP_VERIFIED',node_id:'desktop',targetId:args.targetId,step:args.step,mutation_attempted:true,fixture_test_only:true,external_effect:false,automatic_retry_allowed:false};
 }};
});
const [fa,fb]=InMemoryTransport.createLinkedPair(),fc=new Client({name:'fixture-write',version:'1'});
await fixtureServer.connect(fa);await fc.connect(fb);
try{
 const args={nodeId:'other',targetId:target,expectedPageRevision:'a'.repeat(64),expectedFormRevision:'b'.repeat(64),operationId:'00000000-0000-4000-8000-000000000001',step:'fill',confirmTestAction:true};
 assert.equal((await fc.callTool({name:'write.browser.domain.fixture.step',arguments:args})).structuredContent.status,'BROWSER_FIXTURE_NODE_DENIED');
 assert.equal(fixtureCalls.length,0);
 const r=(await fc.callTool({name:'write.browser.domain.fixture.step',arguments:{...args,nodeId:'desktop'}})).structuredContent;
 assert.equal(r.ok,true);assert.equal(r.fixture_test_only,true);assert.equal(fixtureCalls[0].name,'write.web.node.fixture.action');
}finally{await fc.close();await fixtureServer.close();}
const loopKey=token(),split=createHttp({...site,fixtureTestNode:'desktop',loopFixtureToken:loopKey});
await new Promise(ok=>split.listen(0,'127.0.0.1',ok));
const localUrl=new URL(`http://127.0.0.1:${split.address().port}/mcp`),loopUrl=new URL(localUrl+'/loop-fixture');
let lc;
try{
 for(const [url,key] of [[localUrl,loopKey],[loopUrl,site.ingressToken],[loopUrl,null]]){
  assert.equal((await fetch(url,{method:'POST',headers:key?{authorization:'Bearer '+key}:{},body:'{}'})).status,401);
 }
 lc=new Client({name:'loop-fixture',version:'1'});
 await lc.connect(new StreamableHTTPClientTransport(loopUrl,{requestInit:{headers:{authorization:'Bearer '+loopKey}}}));
 assert.equal(lc.getServerVersion().name,'browser-mcp-loop-fixture');
 const tools=(await lc.listTools()).tools;
 assert.equal(tools.length,3);
 assert.equal(tools.find(t=>t.name==='read_.browser.domain.inspect').inputSchema.properties.targetId.pattern,'^[A-Fa-f0-9]{32}$');
}finally{await lc?.close().catch(()=>{});await new Promise(ok=>split.close(ok));}


const consoleSource=process.env.CONSOLE_MCP_TEST_SOURCE;
if(!consoleSource)throw Error('CONSOLE_MCP_TEST_SOURCE required for real contract qualification');
const root=await mkdtemp(path.join(os.tmpdir(),'browser-domain-e2e-'));
async function free(){for(let i=0;i<40;i++){const s=createServer(),p=49152+Math.floor(Math.random()*16384);try{await new Promise((ok,no)=>{s.once('error',no);s.listen(p,'127.0.0.1',ok)});await new Promise(ok=>s.close(ok));return p}catch{}}throw Error('no port');}
const p=await free();let b=await free();while(b===p)b=await free();
const consoleKey=token(),mainKey=token();
const pathname=path.resolve('mcp-server/src/web-domain-tool-definitions.cjs');
const child=spawn(process.execPath,['dist/index.js'],{cwd:await realpath(consoleSource),stdio:['ignore','pipe','pipe'],env:{
 PATH:process.env.PATH,HOME:root,CONSOLE_MCP_RELEASE_PROBE:'1',CONSOLE_MCP_MANAGED_RUNTIME:'smoke-test',CONSOLE_MCP_AUTH_MODE:'bearer',
 CONSOLE_MCP_PRIVATE_TUNNEL:'1',CONSOLE_MCP_PRIVATE_TUNNEL_SCOPE:'read-write',CONSOLE_MCP_PRIVATE_TUNNEL_TOKEN:mainKey,
 CONSOLE_MCP_BROWSER_CONSUMER:'1',CONSOLE_MCP_BROWSER_CONSUMER_PORT:String(b),CONSOLE_MCP_BROWSER_CONSUMER_TEST_TOKEN:consoleKey,
 CONSOLE_MCP_HOST:'127.0.0.1',CONSOLE_MCP_PORT:String(p),CONSOLE_MCP_WORKSPACE_ROOT:root,CONSOLE_MCP_TRANSCRIPT_DIR:path.join(root,'trace'),
 BROWSER_MCP_CORE_DOMAIN_DEFINITIONS_PATH:pathname}});
let log='',server,client;
for(const s of [child.stdout,child.stderr])s.on('data',x=>log=(log+String(x)).slice(-6000));
try{
 for(let i=0;i<250&&!log.includes('browser-consumer listening');i++){if(child.exitCode!==null)throw Error(log);await new Promise(r=>setTimeout(r,100));}
 assert.match(log,/browser-consumer listening/);
 await assert.rejects(connectConsole(`http://127.0.0.1:${p}/mcp`,mainKey),/IDENTITY/);
 await assert.rejects(connectConsole(`http://127.0.0.1:${b}/mcp`,mainKey));
 const live={...site,consoleEndpoint:`http://127.0.0.1:${b}/mcp`,consoleToken:consoleKey};
 server=createHttp(live);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const url=new URL(`http://127.0.0.1:${server.address().port}/mcp`);
 assert.equal((await fetch(url,{method:'POST',body:'{}'})).status,401);
 assert.equal((await fetch(new URL('/.well-known/oauth-protected-resource',url))).status,404);
 client=new Client({name:'domain-e2e',version:'1'});
 await client.connect(new StreamableHTTPClientTransport(url,{requestInit:{headers:{authorization:'Bearer '+site.ingressToken}}}));
 const result=(await client.callTool({name:'read_.browser.domain.status',arguments:{}})).structuredContent;
 assert.equal(result.ok,true,JSON.stringify(result));assert.equal(result.console_pid,child.pid);assert.equal(result.console_tool_count,consoleAtomicReads.length);
 assert.equal(result.console_module_dependency,false);assert.equal(result.mutation_authorized,false);
 assert.notEqual(result.browser_backend.status,'BROWSER_CONSOLE_TOOL_REFUSED');
 const unknown=(await client.callTool({name:'read_.browser.domain.status',arguments:{nodeId:'unregistered-fixture'}})).structuredContent;
 assert.equal(unknown.browser_backend.status,'REMOTE_NODE_NOT_CONFIGURED');assert.equal(unknown.browser_backend.ok,false);
 console.log('BROWSER_DOMAIN_REAL_CONSOLE_MCP_CONTRACT_PASS');
}finally{await client?.close().catch(()=>{});if(server)await new Promise(ok=>server.close(ok));if(child.exitCode===null){child.kill('SIGTERM');await Promise.race([once(child,'exit'),new Promise(r=>setTimeout(r,2000))]);if(child.exitCode===null)child.kill('SIGKILL');}await rm(root,{recursive:true,force:true});}
