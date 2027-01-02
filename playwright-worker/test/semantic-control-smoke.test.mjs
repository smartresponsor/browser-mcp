import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {revisionError} from '../src/revision-contract.js';
import {resolveFrameByPath} from '../src/frame-path.js';
const source=await readFile(new URL('../src/worker.js',import.meta.url),'utf8');
// Invoke the actual low-level form primitive, not an alternate implementation.
// Admission/receipt binding remains tested by the Console and Worker contracts.
const start=source.indexOf('async function writeField(');
const end=source.indexOf('\nasync function ',start+1);
const boolStart=source.indexOf('function normalizeBooleanMutationValue(');
const boolEnd=source.indexOf('\nfunction ',boolStart+1);
assert.ok(start>=0&&end>start&&boolStart>=0&&boolEnd>boolStart);
const write=new Function('revisionError','resolveFrameByPath',source.slice(start,end)+'\n'+source.slice(boolStart,boolEnd)+'\nreturn writeField;')(revisionError,resolveFrameByPath);
test('existing native checkbox, radio, select and multi-select primitives confirm state',async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage();
  await page.setContent('<label>Consent<input id="check" type="checkbox"></label><label>One<input id="r1" type="radio" value="one" name="r"></label><label>Two<input id="r2" type="radio" value="two" name="r"></label><select id="single"><option value="a">Alpha</option><option value="b">Beta</option></select><select id="multi" multiple><option value="a">Alpha</option><option value="b">Beta</option></select>');
  const check=page.locator('#check');
  assert.equal((await write(page,check,true,{semanticType:'checkbox'})).actual,true);
  assert.equal((await write(page,check,false,{semanticType:'checkbox'})).actual,false);
  const radio=page.locator('#r1');
  const options=[{value:'one',label:'One'},{value:'two',label:'Two'}];
  assert.equal((await write(page,radio,'two',{semanticType:'radio',options})).actual,'two');
  assert.equal(await page.locator('#r2').isChecked(),true);
  assert.equal(await radio.isChecked(),false);
  assert.equal((await write(page,page.locator('#single'),'b',{semanticType:'select'})).actual,'b');
  assert.deepEqual((await write(page,page.locator('#multi'),['a','b'],{semanticType:'select',multiple:true})).actual.sort(),['a','b']);
  await assert.rejects(()=>write(page,radio,'absent',{semanticType:'radio',options}),e=>e.webStatus==='WEB_FIELD_NOT_FOUND');
 }finally{await browser.close();}
});
