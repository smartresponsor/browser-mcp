import test from 'node:test';
import assert from 'node:assert/strict';
import { observeClickPopup } from '../src/popup-postcondition.js';
function fixture(){
 const listeners=new Set(),context={};const origin='https://192.168.0.11';const opener={id:'A'.repeat(32),url:()=>origin+'/index.html',context:()=>context,on:(n,f)=>listeners.add(f),off:(n,f)=>listeners.delete(f)};
 const popup=(url=origin+'/viewer.html',options={})=>({id:options.id??'B'.repeat(32),url:()=>url,context:()=>options.foreign?{}:context,opener:async()=>options.foreign?null:opener,isClosed:()=>false});
 const emit=p=>{for(const f of listeners)f(p)};
 return {opener,popup,emit,listeners};
}
test('same-origin actual opener popup is exact positive click proof',async()=>{
 const f=fixture();const o=observeClickPopup(f.opener,async x=>x.id);f.emit(f.popup());
 assert.deepEqual(await o.prove({timeoutMs:0}),{openerTargetId:'A'.repeat(32),targetId:'B'.repeat(32),sameOrigin:true});o.dispose();assert.equal(f.listeners.size,0);
});
test('reject unrelated, ambiguous, or cross-origin popup',async()=>{
 for(const kind of ['foreign','cross','multiple']){
  const f=fixture();const o=observeClickPopup(f.opener,async x=>x.id);
  if(kind==='foreign')f.emit(f.popup(undefined,{foreign:true}));
  if(kind==='cross')f.emit(f.popup('https://other.invalid/viewer'));
  if(kind==='multiple'){f.emit(f.popup());f.emit(f.popup(undefined,{id:'C'.repeat(32)}));}
  assert.equal(await o.prove({timeoutMs:0}),null);o.dispose();
 }
});
