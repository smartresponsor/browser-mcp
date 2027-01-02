import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {parseScrollRequest,observeViewport} from '../src/viewport-atomics.js';
import {assertExpectedRevisions,revisionError} from '../src/revision-contract.js';
const text=await readFile(new URL('../src/worker.js',import.meta.url),'utf8');
const start=text.indexOf("app.post('/page-scroll', guardedPost");
const end=text.indexOf("\napp.post('/inspect'",start);
assert.ok(start>=0&&end>start);
const register=new Function('app','guardedPost','visibleRequest','parseScrollRequest','ensurePage','captureBoundAction','assertExpectedRevisions','expectedRevisionsFromBody','revisionError','observeViewport','requireActionIdentity','sendWebError',text.slice(start,end));
const id='a'.repeat(32),p='b'.repeat(64),f='c'.repeat(64);
const valid={expectedTargetId:id,expectedPageRevision:p,expectedFormRevision:f,direction:'down'};
async function invoke(input, {guardId=id,afterUrl='https://fixture.invalid/',beforeRevision=p,fail=false}={}){
 let observed=0, captures=0, result, status;
 const guard={evidence:{targetId:guardId}};
 const page={evaluate:async()=>{observed++;if(fail)throw Error('lost');return {ok:true,status:'WEB_SCROLL_VERIFIED',verified:true,mutation_attempted:true};}};
 const before={targetId:id,pageRevision:beforeRevision,formRevision:f,url:'https://fixture.invalid/'};
 let handler;
 register({post(_path,h){handler=h;}},x=>x,{getStore:()=>guard},parseScrollRequest,async()=>page,
  async()=>++captures===1?before:{...before,url:afterUrl},assertExpectedRevisions,b=>({targetId:b.expectedTargetId,pageRevision:b.expectedPageRevision,formRevision:b.expectedFormRevision}),
  revisionError,observeViewport,(a,b)=>assert.equal(a.targetId,b.targetId),
  (_res,error)=>{result={ok:false,status:error.webStatus};});
 await handler({body:input},{status(x){status=x;return this;},json(x){result=x;}});
 return {result,observed,status};
}
test('scroll route checks exact admission and stale revisions before dispatch',async()=>{
 for(const [input,options,status] of [[{...valid,expectedPageRevision:undefined},{},'WEB_SCROLL_ARGUMENTS_INVALID'],[valid,{guardId:'d'.repeat(32)},'WEB_TARGET_STALE'],[valid,{beforeRevision:'e'.repeat(64)},'WEB_PAGE_REVISION_STALE']]){
  const r=await invoke(input,options);assert.equal(r.result.status,status);assert.equal(r.observed,0);
 }
});
test('scroll route does not retry after uncertain outcome and confirms fresh page',async()=>{
 const good=await invoke(valid);assert.equal(good.result.ok,true);assert.equal(good.observed,1);assert.equal(good.result.automatic_retry_allowed,false);
 for(const opts of [{fail:true},{afterUrl:'https://fixture.invalid/changed'}]){
  const r=await invoke(valid,opts);assert.equal(r.result.status,'WEB_SCROLL_POSTCONDITION_UNVERIFIED');assert.equal(r.result.automatic_retry_allowed,false);assert.equal(r.observed,1);
 }
});
