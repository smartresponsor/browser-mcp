// Portable Browser domain service: consume Console's versioned atomic MCP
// contract; never import Console source, launch a browser, or expose a raw proxy.
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { readFile,lstat,realpath,open } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { createWebCoreDomainToolDefinitions } from './web-domain-tool-definitions.js';

export const consoleAtomicReads=Object.freeze([
 'read_.system.console.health','read_.web.browser.status','read_.web.browser.inventory',
 'read_.web.browser.targets','read_.web.page.capture.dom','read_.web.page.capture.form'
]);
const exactKeys=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const canonical=x=>typeof x==='string'&&path.isAbsolute(x)&&path.resolve(x)===x;
const validId=x=>typeof x==='string'&&/^[a-zA-Z0-9._:-]{1,120}$/.test(x);
const targetId=z.string().regex(/^[A-Fa-f0-9]{32}$/);
const nodeId=z.string().regex(/^[a-zA-Z0-9._-]{1,80}$/).optional();
const fixtureAtomic='write.web.node.fixture.action';
const nativeDefinitions=createWebCoreDomainToolDefinitions();
const nativeConsoleNames=nativeDefinitions.map(d=>d.consoleName);
const ARTIFACT_IMPORT='write.web.artifact.import';
const artifactInput=z.object({nodeId:z.string().regex(/^[a-zA-Z0-9._-]{1,80}$/),approved:z.literal(true),approvalText:z.literal('IMPORT'),filename:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.pdf$/i),encoded:z.string().min(1).max(8*1024*1024),expectedSha256:z.string().regex(/^[a-f0-9]{64}$/i)}).strict();
const nativeNodesValid=v=>Array.isArray(v)&&v.length>0&&v.length<=32&&new Set(v).size===v.length&&v.every(x=>typeof x==='string'&&/^[a-zA-Z0-9._-]{1,80}$/.test(x));
const record=x=>x&&typeof x==='object'&&!Array.isArray(x);
const tokenPattern=/^[a-f0-9]{64}$/;
function refusal(code){throw Error(code);}
export function validateConsoleEndpoint(endpoint){
 const m=/^http:\/\/127\.0\.0\.1:(\d{4,5})\/mcp$/.exec(endpoint);
 if(!m||Number(m[1])<1024||Number(m[1])>65535||[3333,3334,3335,3336,3337].includes(Number(m[1])))refusal('BROWSER_CONSOLE_PRIVATE_ENDPOINT_REQUIRED');
 return endpoint;
}
async function ownerCredential(file){
 if(!canonical(file)||await realpath(file)!==file)refusal('BROWSER_CREDENTIAL_CUSTODY');
 const parent=await lstat(path.dirname(file));
 if(!parent.isDirectory()||parent.isSymbolicLink()||(parent.mode&0o022)||![0,process.getuid()].includes(parent.uid))refusal('BROWSER_CREDENTIAL_CUSTODY');
 const fd=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const st=await fd.stat();
  if(!st.isFile()||st.uid!==process.getuid()||st.nlink!==1||st.mode%512!==0o400||![64,65].includes(st.size))refusal('BROWSER_CREDENTIAL_CUSTODY');
  const s=(await fd.readFile('utf8')).trim();
  const after=await fd.stat();
  if(!tokenPattern.test(s)||st.ctimeMs!==after.ctimeMs||st.size!==after.size)refusal('BROWSER_CREDENTIAL_INVALID');
  return s;
 }finally{await fd.close();}
}
export async function loadSite(filename){
 if(process.platform!=='linux'||process.getuid()===0||!canonical(filename)||await realpath(filename)!==filename)refusal('BROWSER_SITE_INVALID');
 const parent=await lstat(path.dirname(filename)),st=await lstat(filename);
 if(parent.uid!==0||!parent.isDirectory()||parent.mode&0o022||st.uid!==0||!st.isFile()||st.nlink!==1||st.mode&0o022||st.size>16384)refusal('BROWSER_SITE_CUSTODY');
 const config=JSON.parse(await readFile(filename,'utf8'));
 const keys=['profile','siteId','hostname','listenPort','ingressCredentialFile','consoleEndpoint','consoleCredentialFile'];
 const {nativeNodes,...baseConfig}=config;
 if((nativeNodes!==undefined&&(!nativeNodesValid(nativeNodes)||nativeNodes.includes(config.fixtureTestNode)))||!(exactKeys(baseConfig,keys)||(exactKeys(baseConfig,[...keys,'fixtureTestNode'])&&validId(config.fixtureTestNode))||(exactKeys(baseConfig,[...keys,'fixtureTestNode','loopFixtureCredentialFile'])&&validId(config.fixtureTestNode)&&canonical(config.loopFixtureCredentialFile)))||
    config.profile!=='console-consumer' || !validId(config.siteId)||config.hostname!==os.hostname()||
    !Number.isInteger(config.listenPort)||config.listenPort<1024||config.listenPort>65535)refusal('BROWSER_SITE_INVALID');
 validateConsoleEndpoint(config.consoleEndpoint);
 if(new URL(config.consoleEndpoint).port===String(config.listenPort)||config.ingressCredentialFile===config.consoleCredentialFile)refusal('BROWSER_SITE_OVERLAP');
 const ingressToken=await ownerCredential(config.ingressCredentialFile),consoleToken=await ownerCredential(config.consoleCredentialFile);
 if(ingressToken===consoleToken)refusal('BROWSER_CREDENTIAL_REUSE_DENIED');
 let loopFixtureToken;
 if(config.loopFixtureCredentialFile){
  if([config.ingressCredentialFile,config.consoleCredentialFile,filename].includes(config.loopFixtureCredentialFile))refusal('BROWSER_CREDENTIAL_REUSE_DENIED');
  loopFixtureToken=await ownerCredential(config.loopFixtureCredentialFile);
  if(loopFixtureToken===ingressToken||loopFixtureToken===consoleToken)refusal('BROWSER_CREDENTIAL_REUSE_DENIED');
 }
 return {...config,ingressToken,consoleToken,loopFixtureToken};
}
function decode(result){
 if(result?.isError){
  // Preserve typed denial identity without treating it as a successful capture.
  if(result.structuredContent?.native_console===true&&result.structuredContent.ok===false)return result.structuredContent;
  if(result.structuredContent?.ok===false&&result.structuredContent?.automatic_retry_allowed===false&&result.structuredContent?.mutation_attempted===false&&typeof result.structuredContent?.node_id==='string'&&/ARTIFACT/.test(String(result.structuredContent?.status)))return result.structuredContent;
  const status=result.structuredContent?.status;
  const node=result.structuredContent?.node_id;
  const d=result.structuredContent;
  if(d?.fixture_test_only===true&&d.external_effect===false&&d.automatic_retry_allowed===false&&typeof d.mutation_attempted==='boolean')
    return {ok:false,status:typeof status==='string'&&/^[A-Z0-9_]{1,120}$/.test(status)?status:'BROWSER_FIXTURE_OUTCOME_UNVERIFIED',node_id:node,fixture_test_only:true,external_effect:false,mutation_attempted:d.mutation_attempted,outcome_unknown:d.outcome_unknown===true,automatic_retry_allowed:false};
  return {ok:false,status:typeof status==='string'&&/^[A-Z0-9_]{1,120}$/.test(status)?status:'BROWSER_CONSOLE_TOOL_REFUSED',...(typeof node==='string'&&/^[a-zA-Z0-9._-]{1,80}$/.test(node)?{node_id:node}:{})};
 }
 if(record(result.structuredContent))return result.structuredContent;
 const t=result.content?.filter(c=>c.type==='text');
 if(t?.length===1&&t[0].text.length<=262144){try{const v=JSON.parse(t[0].text);if(record(v))return v;}catch{}}
 return {ok:false,status:'BROWSER_CONSOLE_RESPONSE_INVALID'};
}
export async function connectConsole(endpoint,token,fixtureTest=false,native=false){
 validateConsoleEndpoint(endpoint);if(!tokenPattern.test(token))refusal('BROWSER_CONSOLE_CREDENTIAL_INVALID');
 const c=new Client({name:'browser-mcp-domain-consumer',version:'1'});
 const transport=new StreamableHTTPClientTransport(new URL(endpoint),{requestInit:{headers:{authorization:'Bearer '+token},redirect:'error'}});
 try{
  await c.connect(transport,{timeout:10000});
  if(c.getServerVersion()?.name!=='console-browser-consumer')refusal('BROWSER_CONSOLE_IDENTITY_MISMATCH');
  const catalog=(await c.listTools({}, {timeout:10000})).tools;
  const artifact=native&&catalog.some(t=>t.name===ARTIFACT_IMPORT);
  const expected=[...new Set([...consoleAtomicReads,...(fixtureTest?[fixtureAtomic]:[]),...(native?nativeConsoleNames:[]),...(artifact?[ARTIFACT_IMPORT]:[])])];
  if(catalog.length!==expected.length||new Set(catalog.map(t=>t.name)).size!==expected.length||
    catalog.some(t=>!expected.includes(t.name)||t.annotations?.readOnlyHint!==t.name.startsWith('read_.')||/definitions could not be loaded/i.test(t.description||'')))
    refusal('BROWSER_CONSOLE_CONTRACT_MISMATCH');
  const invoke=async(name,args)=>{
   if(!expected.includes(name))refusal('BROWSER_CONSOLE_ATOMIC_NOT_ADMITTED');
   return decode(await c.callTool({name,arguments:args},undefined,{timeout:native?110000:12000}));
  };
  const health=await invoke('read_.system.console.health',{});
  if(health.ok!==true||!Number.isInteger(health.pid)||health.pid<=0)refusal('BROWSER_CONSOLE_HEALTH_UNVERIFIED');
  return {invoke,health,artifactImport:artifact,close:()=>c.close()};
 }catch(e){await c.close().catch(()=>{});throw e;}
}
const text=value=>({structuredContent:value,content:[{type:'text',text:JSON.stringify(value)}]});
export function createDomainServer(site,connector=connectConsole,role='external'){
 if(role==='loop-fixture'&&!site.fixtureTestNode)refusal('BROWSER_LOOP_FIXTURE_UNAVAILABLE');
 const mcp=new McpServer({name:role==='loop-fixture'?'browser-mcp-loop-fixture':'browser-mcp',version:'1.0.0'});
 const use=async(fn)=>{
  let c;
  try{c=await connector(site.consoleEndpoint,site.consoleToken,Boolean(site.fixtureTestNode),Boolean(site.nativeNodes?.length));return text(await fn(c));}
  catch{return text({ok:false,status:'BROWSER_CONSOLE_UNAVAILABLE',mutation_attempted:false});}
  finally{await c?.close().catch(()=>{});}
 };
 mcp.registerTool('read_.browser.domain.status',{description:'Verify the independent Browser domain and its Console atomic contract. No browser is launched.',inputSchema:z.object({nodeId}).strict(),annotations:{readOnlyHint:true}},input=>use(async c=>{
  if(role==='loop-fixture'&&input.nodeId!==site.fixtureTestNode)return {ok:false,status:'BROWSER_FIXTURE_NODE_DENIED',mutation_authorized:false};
  const backend=await c.invoke('read_.web.browser.status',{timeoutMs:2000,...(input.nodeId?{nodeId:input.nodeId}:{})});
  if(input.nodeId&&backend.node_id!==input.nodeId)return {ok:false,status:'BROWSER_NODE_IDENTITY_UNVERIFIED',mutation_authorized:false};
  return {ok:true,status:'BROWSER_DOMAIN_CONSUMER_READY',site_id:site.siteId,hostname:site.hostname,pid:process.pid,
    console_pid:c.health.pid,console_tool_count:new Set([...consoleAtomicReads,...(site.fixtureTestNode?[fixtureAtomic]:[]),...(site.nativeNodes?.length?nativeConsoleNames:[]),...(c.artifactImport?[ARTIFACT_IMPORT]:[])]).size,artifact_import_router_available:c.artifactImport===true,console_module_dependency:false,fixture_test_authorized:site.fixtureTestNode!==undefined&&input.nodeId===site.fixtureTestNode&&backend.ok===true,
    mutation_authorized:role==='external'&&site.nativeNodes?.includes(input.nodeId)===true&&backend.native_console_ready===true&&backend.ok===true,browser_backend:{ok:backend.ok===true,status:typeof backend.status==='string'?backend.status:'UNKNOWN',...(input.nodeId?{node_id:input.nodeId}:{}),...(Number.isInteger(backend.page_target_count)?{page_target_count:backend.page_target_count}:{}),visibility_verified:backend.visibility_verified===true,user_interaction_ready:backend.user_interaction_ready===true}};
 }));
 mcp.registerTool('read_.browser.domain.inspect',{description:'Inspect one exact target with Console-owned revision-bound DOM and semantic form capture; never changes the target.',inputSchema:z.object({targetId,browserSession:z.enum(['isolated','visible']),nodeId}).strict(),annotations:{readOnlyHint:true}},input=>use(async c=>{
  const {targetId,browserSession,nodeId}=input;
  if(role==='loop-fixture'&&nodeId!==site.fixtureTestNode)return {ok:false,status:'BROWSER_FIXTURE_NODE_DENIED',mutation_attempted:false};
  if(nodeId&&browserSession!=='visible')return {ok:false,status:'BROWSER_NODE_VISIBLE_PROFILE_REQUIRED',mutation_attempted:false};
  const args={targetId,browserSession,...(nodeId?{nodeId}:{})};
  const dom=await c.invoke('read_.web.page.capture.dom',args);
  if(dom.ok!==true||dom.targetId!==targetId||dom.captureView!=='dom'||nodeId&&dom.node_id!==nodeId)return {ok:false,status:'BROWSER_DOM_IDENTITY_UNVERIFIED',providerStatus:typeof dom.status==='string'?dom.status:'UNKNOWN',mutation_attempted:false};
  const form=await c.invoke('read_.web.page.capture.form',args);
  if(form.ok!==true||form.targetId!==targetId||form.captureView!=='form'||nodeId&&form.node_id!==nodeId||typeof dom.pageRevision!=='string'||dom.pageRevision!==form.pageRevision)
   return {ok:false,status:'BROWSER_CAPTURE_REVISION_UNVERIFIED',mutation_attempted:false};
  const result={ok:true,status:'BROWSER_DOMAIN_INSPECTION_VERIFIED',targetId,...(nodeId?{node_id:nodeId}:{}),pageRevision:form.pageRevision,formRevision:form.formRevision,dom,form,mutation_attempted:false};
  if(JSON.stringify(result).length>262144)return {ok:false,status:'BROWSER_CAPTURE_TOO_LARGE',mutation_attempted:false};
  return result;
 }));
 if(role==='external'&&site.nativeNodes?.length)for(const definition of nativeDefinitions){
  const name=definition.consoleName,mutating=definition.access==='write';
  const extensions={
   nodeId:z.string().regex(/^[a-zA-Z0-9._-]{1,80}$/),browserSession:z.literal('visible').optional(),
   ...(['read_.web.page.capture','write.web.target.open','write.web.form.proposal.preview'].includes(name)?{targetId}:{}),
   ...(name==='write.web.page.click'?{cookieConsentAction:z.literal('reject_optional').optional(),approved:z.boolean().optional(),expectedUrl:z.string().optional()}:{}),
   ...(name==='write.web.browser.bind'?{workflowControl:z.discriminatedUnion('action',[
    z.object({action:z.literal('reserve'),workflowId:z.string().uuid(),level:z.enum(['browser','target']),ttlMs:z.number().int().min(1).max(30000)}).strict(),
    z.object({action:z.literal('renew'),workflowId:z.string().uuid(),generation:z.string().uuid(),ttlMs:z.number().int().min(1).max(30000)}).strict(),
    z.object({action:z.literal('release'),workflowId:z.string().uuid(),generation:z.string().uuid()}).strict()
   ]).optional()}:{}),
   ...(['read_.web.page.capture','write.web.form.proposal.preview','write.web.form.fill'].includes(name)?{workflowFence:z.object({workflowId:z.string().uuid(),generation:z.string().uuid()}).strict().optional()}:{}),
  };
  mcp.registerTool(definition.canonicalName,{description:definition.description+' Requires an explicitly configured native node. Existing local Console approvals and revision checks apply.',inputSchema:definition.inputSchema.extend(extensions).strict(),annotations:{readOnlyHint:!mutating,idempotentHint:false}},async input=>{
   const denied=(status,attempted=false)=>text({ok:false,status,node_id:input.nodeId,mutation_attempted:attempted,outcome_unknown:attempted,automatic_retry_allowed:false});
   if(!site.nativeNodes.includes(input.nodeId))return denied('BROWSER_NATIVE_NODE_DENIED');
   let c,dispatched=false;
   try{
    c=await connector(site.consoleEndpoint,site.consoleToken,Boolean(site.fixtureTestNode),true);
    dispatched=true;const v=await c.invoke(name,{...input,browserSession:'visible'});
    if(v.node_id!==input.nodeId||v.native_console!==true||v.automatic_retry_allowed!==false||typeof v.ok!=='boolean')return denied('BROWSER_NATIVE_OUTCOME_UNVERIFIED',mutating);
    return text(v);
   }catch{return denied(dispatched?'BROWSER_NATIVE_OUTCOME_UNVERIFIED':'BROWSER_CONSOLE_UNAVAILABLE',dispatched&&mutating);}
   finally{await c?.close().catch(()=>{});}
  });
 }
 if(role==='external'&&site.nativeNodes?.length)mcp.registerTool('web.artifact.import',{description:'Import explicitly approved SHA256 PDF into the selected native Console upload root; never uploads or submits a form.',inputSchema:artifactInput,annotations:{readOnlyHint:false,idempotentHint:false}},async input=>{
   const denied=(status,attempted=false)=>text({ok:false,status,node_id:input.nodeId,mutation_attempted:attempted,outcome_unknown:attempted,automatic_retry_allowed:false});
   if(!site.nativeNodes.includes(input.nodeId))return denied('BROWSER_NATIVE_NODE_DENIED');
   let c,dispatched=false;try{
    c=await connector(site.consoleEndpoint,site.consoleToken,Boolean(site.fixtureTestNode),true);
    if(c.artifactImport!==true)return denied('BROWSER_NATIVE_ARTIFACT_IMPORT_NOT_CONFIGURED');
    dispatched=true;const v=await c.invoke(ARTIFACT_IMPORT,input);
    if(v.node_id!==input.nodeId||typeof v.ok!=='boolean'||v.automatic_retry_allowed!==false)return denied('BROWSER_NATIVE_ARTIFACT_OUTCOME_UNVERIFIED',true);
    if(v.ok&&(v.native_console!==true||v.status!=='WEB_ARTIFACT_IMPORTED'||v.sha256!==input.expectedSha256.toLowerCase()||v.mime!=='application/pdf'||typeof v.artifactRef!=='string'))return denied('BROWSER_NATIVE_ARTIFACT_OUTCOME_UNVERIFIED',true);
    return text(v);
   }catch{return denied(dispatched?'BROWSER_NATIVE_ARTIFACT_OUTCOME_UNVERIFIED':'BROWSER_CONSOLE_UNAVAILABLE',dispatched);}
   finally{await c?.close().catch(()=>{});}
  });
 if(site.fixtureTestNode)mcp.registerTool('write.browser.domain.fixture.step',{description:'Perform an explicitly confirmed local qualification-fixture step on the configured node only; no external submission.',inputSchema:z.object({nodeId:z.string().regex(/^[a-zA-Z0-9._-]{1,80}$/),targetId,expectedPageRevision:z.string().regex(/^[a-f0-9]{64}$/),expectedFormRevision:z.string().regex(/^[a-f0-9]{64}$/),operationId:z.string().uuid(),step:z.enum(['fill','preview','submit']),confirmTestAction:z.literal(true)}).strict(),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}},async input=>{
  if(input.nodeId!==site.fixtureTestNode)return text({ok:false,status:'BROWSER_FIXTURE_NODE_DENIED',mutation_attempted:false,automatic_retry_allowed:false});
  let c,dispatched=false;
  try{
   c=await connector(site.consoleEndpoint,site.consoleToken,true,Boolean(site.nativeNodes?.length));
   dispatched=true;
   const r=await c.invoke(fixtureAtomic,input);
   if(r.node_id!==site.fixtureTestNode||r.fixture_test_only!==true||r.external_effect!==false||r.automatic_retry_allowed!==false||
      typeof r.mutation_attempted!=='boolean'||r.ok===true&&(r.step!==input.step||r.targetId!==input.targetId||r.status!=='NODE_FIXTURE_STEP_VERIFIED'||r.mutation_attempted!==true))
     refusal('BROWSER_FIXTURE_OUTCOME_UNVERIFIED');
   return text(r);
  }catch{return text({ok:false,status:dispatched?'BROWSER_FIXTURE_OUTCOME_UNVERIFIED':'BROWSER_CONSOLE_UNAVAILABLE',mutation_attempted:dispatched,outcome_unknown:dispatched,fixture_test_only:true,external_effect:false,automatic_retry_allowed:false});}
  finally{await c?.close().catch(()=>{});}
 });
 return mcp;
}
export function createHttp(site){
 return createServer({requestTimeout:120000,headersTimeout:5000},async(req,res)=>{
  const send=(s,v)=>{if(!res.headersSent)res.writeHead(s,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(v));};
  const role=req.url==='/mcp'?'external':req.url==='/mcp/loop-fixture'&&site.loopFixtureToken?'loop-fixture':null;
  if(!role)return send(404,{error:'NOT_FOUND'});
  if(req.method!=='POST')return send(405,{error:'POST_REQUIRED'});
  const auth=req.headers.authorization,token=role==='loop-fixture'?site.loopFixtureToken:site.ingressToken;
  if(typeof auth!=='string'||!/^Bearer [a-f0-9]{64}$/.test(auth)||!timingSafeEqual(Buffer.from(auth.slice(7)),Buffer.from(token)))return send(401,{error:'AUTHENTICATION_REQUIRED'});
  let body;try{const chunks=[];let size=0;for await(const c of req){size+=c.length;if(size>8*1024*1024+4096)return send(413,{error:'BODY_LIMIT'});chunks.push(c);}body=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!record(body))return send(400,{error:'BAD_REQUEST'});if(size>65536&&!(role==='external'&&site.nativeNodes?.length&&body.method==='tools/call'&&body.params?.name==='web.artifact.import'&&artifactInput.safeParse(body.params.arguments).success))return send(413,{error:'BODY_LIMIT'});}catch{return send(400,{error:'BAD_REQUEST'});}
  const mcp=createDomainServer(site,connectConsole,role),t=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
  res.once('close',()=>{void t.close().catch(()=>{});void mcp.close().catch(()=>{});});
  try{await mcp.connect(t);await t.handleRequest(req,res,body);}catch{if(!res.headersSent)send(500,{error:'BROWSER_PROTOCOL_ERROR'});else res.destroy();}
 });
}
if(process.argv[1] && path.resolve(process.argv[1])===new URL(import.meta.url).pathname){
 try{
  const site=await loadSite(process.argv[2]);const server=createHttp(site);
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(site.listenPort,'127.0.0.1',resolve);});
  for(const sig of ['SIGTERM','SIGINT'])process.once(sig,()=>server.close(()=>process.exit(0)));
  console.log(JSON.stringify({status:'BROWSER_CONSUMER_LISTENING',site_id:site.siteId,port:site.listenPort,mutation_authorized:Boolean(site.nativeNodes?.length)}));
 }catch{console.error('BROWSER_CONSUMER_START_DENIED');process.exitCode=1;}
}
