import test from 'node:test';
import assert from 'node:assert/strict';
import { findExactAttachedPage, readExactPageTargetId } from './exact-target-lookup.js';
const id=i=>i.toString(16).padStart(32,'0');
const make=i=>({id:id(i),isClosed:()=>false});
test('verified preferred page needs one exact probe even with 34 tabs',async()=>{
 const pages=Array.from({length:34},(_,i)=>make(i+1));let calls=0;
 assert.equal(await findExactAttachedPage(pages,pages[23].id,pages[23],{readId:async p=>{calls++;return p.id;}}),pages[23]);
 assert.equal(calls,1);
});
test('bounded batch lookup and duplicate identity denial',async()=>{
 const pages=Array.from({length:34},(_,i)=>make(i+1));let active=0,max=0;
 const readId=async p=>{active++;max=Math.max(max,active);await new Promise(r=>setImmediate(r));active--;return p.id;};
 assert.equal(await findExactAttachedPage(pages,pages[23].id,null,{readId}),pages[23]);assert.ok(max<=8);
 await assert.rejects(findExactAttachedPage([pages[0],{...pages[0]}],pages[0].id,null,{readId}),/Ambiguous/);
 assert.equal(await findExactAttachedPage(pages,id(99),null,{readId}),null);
 await assert.rejects(findExactAttachedPage(pages,id(99),null,{readId:async()=>{throw Error('unknown');}}),/unknown/);
});
test('timeout never returns fallback ID; a late CDP session is detached',async()=>{
 let detached=0,resolve;
 const page={isClosed:()=>false,context:()=>({newCDPSession:()=>new Promise(r=>{resolve=r;})})};
 await assert.rejects(readExactPageTargetId(page,5),/deadline/);
 resolve({send:async()=>{throw Error('must not send after timeout');},detach:async()=>{detached++;}});
 await new Promise(r=>setImmediate(r));assert.equal(detached,1);
});
test('deadline expires without selecting partially scanned inventory',async()=>{
 let t=0;const p=make(1);
 await assert.rejects(findExactAttachedPage([p],p.id,null,{now:()=>t,budgetMs:5,readId:async()=>{t=6;return p.id;}}),/deadline/);
});
