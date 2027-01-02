import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {assertCookieAuthorization} from '../src/cookie-consent.js';
import {assertExpectedRevisions,revisionError} from '../src/revision-contract.js';
import {requireActionIdentity,attemptedActionFailure} from '../src/action-identity.js';
const source=await readFile(new URL('../src/worker.js',import.meta.url),'utf8');
const start=source.indexOf("app.post('/cookie-reject-optional', guardedPost"),end=source.indexOf("\napp.post('/click'",start);
assert.ok(start>=0&&end>start&&source.includes("'/click','/cookie-reject-optional','/review-before-submit'"));
const register=new Function('app','guardedPost','normalizeExecutionCorrelation','assertCookieAuthorization','visibleRequest','ensurePage','ensureNotChallenge','captureBoundAction','assertExpectedRevisions','expectedRevisionsFromBody','revisionError','bindCookieRejectControl','beginActionEvidence','getPolicy','requireActionIdentity','attemptedActionFailure','sendWebError',source.slice(start,end));
const targetId='a'.repeat(32),pageRevision='b'.repeat(64),formRevision='c'.repeat(64),url='https://fixture.invalid/';
const valid={approved:true,cookieConsentAction:'reject_optional',expectedTargetId:targetId,expectedPageRevision:pageRevision,expectedFormRevision:formRevision,expectedUrl:url};
async function invoke(input,{guardId=targetId,beforeUrl=url,firstBoundary=false,lateBoundary=false,failClick=false,failDismiss=false,afterUrl=url,afterId=targetId}={}){
 let handler,result,clicks=0,captures=0,boundaries=0,evidence=0,bound=0,disposed=0;
 const guard={evidence:{targetId:guardId}};
 const before={targetId,browserSessionId:'fixture-session',pageRevision,formRevision,url:beforeUrl};
 register({post(_path,h){handler=h;}},x=>x,()=>null,assertCookieAuthorization,{getStore:()=>guard},
  async()=>({}),async(_t,opts)=>{assert.equal(opts.consentMutation,true);if(++boundaries===1&&firstBoundary||boundaries===2&&lateBoundary)throw revisionError('WEB_AUTH_ACTION_REQUIRED','Competing boundary');},
  async()=>++captures<=2?before:{...before,targetId:afterId,url:afterUrl},
  assertExpectedRevisions,b=>({targetId:b.expectedTargetId,pageRevision:b.expectedPageRevision,formRevision:b.expectedFormRevision}),
  revisionError,async()=>{bound++;return {label:'Reject all cookies',revalidate:async()=>{},click:async()=>{clicks++;if(failClick)throw Error('lost');},verifyDismissed:async()=>{if(failDismiss)throw Error('not dismissed');},dispose:async()=>{disposed++;}};},
  async()=>{evidence++;return {id:'test'};},()=>({approvalReceiptRoot:'/fixture'}),requireActionIdentity,attemptedActionFailure,
  (_res,error)=>{result={ok:false,status:error.webStatus};});
 await handler({body:input},{status(){return this;},json(x){result=x;}});
 return {result,clicks,evidence,bound,disposed,attempted:guard.actionAttempted===true};
}
test('cookie route refuses unapproved, wrong target, stale revision/URL or competing human boundary before dispatch',async()=>{
 for(const [input,opts] of [[{...valid,approved:false},{}],[valid,{guardId:'d'.repeat(32)}],[{...valid,expectedPageRevision:'e'.repeat(64)},{}],[valid,{beforeUrl:'https://fixture.invalid/different'}],[valid,{firstBoundary:true}],[valid,{lateBoundary:true}]]){
  const r=await invoke(input,opts);assert.equal(r.result.ok,false);assert.equal(r.clicks,0);assert.equal(r.attempted,false);
 }
});
test('successful cookie action is exactly once and verifies same target and URL',async()=>{
 const r=await invoke(valid);assert.equal(r.result.status,'WEB_COOKIE_OPTIONAL_REJECTED');assert.equal(r.result.verified,true);assert.equal(r.result.targetId,targetId);assert.equal(r.clicks,1);assert.equal(r.evidence,1);assert.equal(r.disposed,1);assert.equal(r.result.automatic_retry_allowed,false);
});
test('cookie action failure or changed target/URL is uncertain and never retried',async()=>{
 for(const opts of [{failClick:true},{failDismiss:true},{afterUrl:'https://fixture.invalid/redirect'},{afterId:'f'.repeat(32)}]){
  const r=await invoke(valid,opts);assert.equal(r.result.status,'WEB_COOKIE_POSTCONDITION_UNVERIFIED');assert.equal(r.result.outcome_unknown,true);assert.equal(r.result.automatic_retry_allowed,false);assert.equal(r.clicks,1);assert.equal(r.disposed,1);
 }
});
