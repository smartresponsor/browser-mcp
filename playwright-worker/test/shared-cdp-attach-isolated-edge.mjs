import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {attachSharedBrowser} from '../src/shared-cdp-attach.js';
const dir=await mkdtemp(path.join(tmpdir(),'mcpp-cdp-attach-test-'));
const proc=spawn('/opt/microsoft/msedge/msedge',['--headless=new','--user-data-dir='+dir,'--remote-debugging-port=0','--disable-background-networking','--no-first-run','--no-default-browser-check','about:blank'],{stdio:'ignore'});
let connection;
let endpoint;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
try {
  let instance;
  for(let i=0;i<100;i++){
    if(proc.exitCode!==null||proc.signalCode!==null)throw new Error('isolated Edge exited '+(proc.exitCode??proc.signalCode));
    try{const [port,ws]=(await readFile(path.join(dir,'DevToolsActivePort'),'utf8')).trim().split(/\r?\n/);endpoint='http://127.0.0.1:'+port;instance=ws;break;}catch{await sleep(100);}
  }
  assert.ok(endpoint);
  let r=await attachSharedBrowser({endpoint,expectedInstance:instance,chromium,timeoutMs:10000});connection=r.connectedBrowser;
  for(let i=1;i<13;i++)await r.context.newPage();
  assert.equal(r.context.pages().length,13);
  await connection.close(); connection=null;
  assert.equal(proc.exitCode,null);
  const start=performance.now();
  r=await attachSharedBrowser({endpoint,expectedInstance:instance,chromium,timeoutMs:10000});connection=r.connectedBrowser;
  assert.equal(r.context.pages().length,13);
  assert.equal(await r.context.pages()[0].evaluate(()=>document.readyState),'complete');
  await connection.close(); connection=null;
  assert.equal(proc.exitCode,null);
  const list=await (await fetch(endpoint+'/json/list')).json();
  assert.equal(list.filter(t=>t.type==='page').length,13);
  console.log(JSON.stringify({status:'ISOLATED_EDGE_ATTACH_PASS',tabs:13,elapsed_ms:Math.round(performance.now()-start),browser_preserved:true}));
} finally {
  if(connection)await connection.close().catch(()=>{});
  if(proc.exitCode===null&&proc.signalCode===null){proc.kill('SIGTERM');for(let i=0;i<30&&proc.exitCode===null&&proc.signalCode===null;i++)await sleep(100);}
  if(proc.exitCode===null&&proc.signalCode===null)proc.kill('SIGKILL');
  await rm(dir,{recursive:true,force:true}).catch(()=>{});
}
