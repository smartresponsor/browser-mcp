import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from '@playwright/test';
import { inspectAssociatedRadio, chooseAssociatedRadio } from '../src/associated-radio.js';
const style='<style>input[type=radio]{width:0;height:0;opacity:0;position:absolute}label{display:inline-block;width:24px;height:20px;background:#ddd}label:before{content:"";display:block} .row{display:flex;gap:8px}</style>';
const row=(id,name,text)=>'<div class="row"><div><input type="radio" name="'+name+'" id="'+id+'" aria-label="Question" value="on"><label for="'+id+'"></label></div><div>'+text+'</div></div>';
const group=(i)=>'<fieldset><legend>Question '+i+'</legend>'+row('no'+i,'g'+i,'No')+row('yes'+i,'g'+i,'Yes')+'</fieldset>';
test('19 identical-label groups: exact visible associated label selects only requested group; duplicate value denied',async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage();await page.setContent(style+Array.from({length:19},(_,i)=>group(i)).join(''));
  const radio=page.locator('#no7'),e=await radio.evaluate(inspectAssociatedRadio);assert.equal(e.options.length,2);assert.equal(e.options[1].label,'Yes');
  await assert.rejects(()=>chooseAssociatedRadio(radio,'on',e),x=>x.webStatus==='WEB_FIELD_AMBIGUOUS');
  assert.equal(await page.locator('input:checked').count(),0);
  assert.equal((await chooseAssociatedRadio(radio,'Yes',e)).selectionVerified,true);
  assert.equal(await page.locator('#yes7').isChecked(),true);assert.equal(await page.locator('input:checked').count(),1);
  const selected=page.locator('#no7'),fresh=await selected.evaluate(inspectAssociatedRadio);
  assert.equal((await chooseAssociatedRadio(selected,true,fresh)).actualLabel,'No');assert.equal(await selected.isChecked(),true);assert.equal(await page.locator('#yes7').isChecked(),false);assert.equal(await page.locator('input:checked').count(),1);
  await page.locator('#yes7').evaluate(n=>{n.parentElement.nextElementSibling.textContent='Different'});
  await assert.rejects(()=>chooseAssociatedRadio(radio,'Yes',fresh),x=>x.webStatus==='WEB_FORM_REVISION_STALE');
 }finally{await browser.close();}
});
test('reject hidden or ambiguous label, duplicate visible option text, unrelated group, disabled control, missing fieldset',async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const p=await browser.newPage();
  for(const html of [
   group(1).replace('<label for="yes1">','<label style="display:none" for="yes1">'),
   group(1).replace('<label for="yes1"></label>','<label for="yes1"></label><label for="yes1"></label>'),
   group(1).replace('>Yes</div>','>No</div>'),
   group(1)+group(2).replaceAll('g2','g1'),
   group(1).replace('id="yes1"','id="yes1" disabled'),
   group(1).replace('<fieldset>','<div>').replace('</fieldset>','</div>'),
   group(1).replace('<div>Yes</div>','<div><button>Yes</button></div>')
  ]){await p.setContent(style+html);assert.equal(await p.locator('#no1').evaluate(inspectAssociatedRadio),null);}
 }finally{await browser.close();}
});
test('native label click does not fake checked state when page refuses the click',async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{const p=await browser.newPage();await p.setContent(style+group(1));await p.locator('label[for=yes1]').evaluate(n=>n.addEventListener('click',e=>e.preventDefault()));
 const r=p.locator('#no1'),e=await r.evaluate(inspectAssociatedRadio);await assert.rejects(()=>chooseAssociatedRadio(r,'Yes',e),x=>x.webStatus==='WEB_VALIDATION_FAILED');assert.equal(await p.locator('input:checked').count(),0);
 }finally{await browser.close()}
});
test('actual Worker capture projects the input identity, visible proxy, exact label and revision',async()=>{
 const { readFile }=await import('node:fs/promises');
 const { evaluateLocatorBatches }=await import('../src/dom-capture-batches.js');
 const { hashStableJson, buildRevisionEnvelope }=await import('../src/revision-contract.js');
 const src=await readFile(new URL('../src/worker.js',import.meta.url),'utf8');
 const a=src.indexOf('async function snapshotFieldsInFrame('),b=src.indexOf('\nasync function snapshotFields(target)',a);
 assert.ok(a>=0&&b>a);
 const snapshot=new Function('evaluateLocatorBatches','hashStableJson','inspectAssociatedRadio','SEMANTIC_FIELD_SELECTOR',src.slice(a,b)+'\nreturn snapshotFieldsInFrame;')(evaluateLocatorBatches,hashStableJson,inspectAssociatedRadio,'input, textarea, select, [contenteditable="true"], [role="combobox"], [role="switch"], [aria-autocomplete], input[list], [role="slider"], [role="spinbutton"]');
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const p=await browser.newPage();await p.setContent(style+group(1)+group(2)+'<input type="text" style="display:none" id="secret">');
  const f=await snapshot(p.mainFrame(),[],'about:blank','');
  assert.equal(f.length,5);assert.equal(f.filter(x=>x.radioActivation&&x.safeEditable&&x.visible&&x.nativeInputVisible===false).length,4);
  assert.equal(f.find(x=>x.id==='secret').safeEditable,false);
  assert.equal(f.find(x=>x.id==='yes2').labelText,'Yes');
  const before=buildRevisionEnvelope({targetId:'fixture',url:'about:blank',title:'',textHash:'fixture',fields:f});
  const chosen=f.find(x=>x.id==='yes2');assert.equal((await chooseAssociatedRadio(p.locator('#yes2'),true,chosen.radioActivation)).actualLabel,'Yes');
  const next=await snapshot(p.mainFrame(),[],'about:blank','');assert.notEqual(buildRevisionEnvelope({targetId:'fixture',url:'about:blank',title:'',textHash:'fixture',fields:next}).formRevision,before.formRevision);
  assert.equal(next.find(x=>x.id==='yes2').checked,true);assert.equal(next.find(x=>x.id==='yes1').checked,false);
  assert.equal(next.find(x=>x.id==='yes2').controlId,chosen.controlId);
 }finally{await browser.close();}
});
