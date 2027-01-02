import { revisionError } from './revision-contract.js';

const ENDPOINT='http://127.0.0.1:9224';
const TARGET=/^[a-f0-9]{32}$/i;
const INSTANCE=/^\/devtools\/browser\/[a-zA-Z0-9-]{1,128}$/;
const safeHttp=value=>{
  try {
    const u=new URL(value);
    return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u:null;
  } catch { return null; }
};
const stale=()=>revisionError('WEB_TARGET_STALE','Exact browser identity changed before renderer recovery.');
const unready=()=>revisionError('WEB_TARGET_RESTORE_REQUIRED','The exact target has no committed renderer. Explicitly open its current recorded HTTP(S) URL to restore it.',{stage:'uncommitted_renderer',automatic_retry_allowed:false});
const uncertain=stage=>Object.assign(revisionError('WEB_TARGET_RESTORE_OUTCOME_UNKNOWN','Exact renderer navigation was attempted, but a committed page could not be confirmed.',{stage,automatic_retry_allowed:false}),{mutationAttempted:true});
const socketUrl=(value,pathname)=>{
  let u;try{u=new URL(value)}catch{throw stale()}
  if(u.protocol!=='ws:'||u.hostname!=='127.0.0.1'||u.port!=='9224'||u.pathname!==pathname||u.username||u.password||u.search||u.hash)throw stale();
  return u.href;
};
function checkedEvidence(proof,targetId,foreground){
  const e=proof?.evidence;
  if(proof?.ok!==true||proof.cdp_ready!==true||!TARGET.test(targetId??'')||e?.targetId!==targetId||
     e.endpoint!==ENDPOINT||!INSTANCE.test(e.browserInstance??'')||!Number.isSafeInteger(e.cdpWindowId)||!e.browserPid||
     (foreground&&(proof.visibility_verified!==true||proof.user_interaction_ready!==true||!e.windowId||!e.guiSessionId)))throw stale();
  return e;
}
const equalRuntime=(a,b)=>['host','os','userId','guiSessionId','browserPid','processStartedAt','profile','display','endpoint','browserInstance','targetId','windowId','cdpWindowId'].every(k=>a[k]!==null&&a[k]!==undefined&&a[k]===b[k]);
const emptyExpression='({blank:location.href==="about:blank",visible:document.visibilityState==="visible",focused:document.hasFocus(),ready:document.readyState,empty:!!document.body&&!document.body.textContent.trim()&&!document.querySelector("input,textarea,select,form,[contenteditable=true],iframe,frame")})';

async function inventory(e,read,signal){
  signal.throwIfAborted();
  const version=await read(9224,'/json/version'), root=socketUrl(version?.webSocketDebuggerUrl,e.browserInstance);
  const list=await read(9224,'/json/list');
  if(!Array.isArray(list))throw stale();
  const matches=list.filter(t=>t?.type==='page'&&t.id===e.targetId);
  if(matches.length!==1)throw stale();
  return {root,ws:socketUrl(matches[0].webSocketDebuggerUrl,'/devtools/page/'+e.targetId),url:safeHttp(matches[0].url)};
}

/** Evidence only. A persisted HTTP target with an empty main frame and an empty initial document is not attached-ready. */
export async function inspectDormantExactTarget({proof,targetId,read,command,signal=AbortSignal.timeout(7000),foreground=false}){
  const e=checkedEvidence(proof,targetId,foreground);
  const a=await inventory(e,read,signal);
  if(!a.url)return null;
  const frame=await command(a.ws,'Page.getFrameTree',{},false,signal);
  if(typeof frame?.frameTree?.frame?.url!=='string')throw stale();
  if(frame.frameTree.frame.url!==''||frame.frameTree.childFrames?.length)return null;
  const doc=await command(a.ws,'Runtime.evaluate',{expression:emptyExpression,returnByValue:true},false,signal);
  const v=doc?.result?.value;
  if(doc?.exceptionDetails||!v||v.blank!==true||v.empty!==true||v.ready!=='complete')return null;
  if(foreground&&(v.visible!==true||v.focused!==true))throw stale();
  const h=await command(a.ws,'Page.getNavigationHistory',{},false,signal);
  if(h?.currentIndex!==0||h.entries?.length!==1||!['','about:blank'].includes(h.entries[0]?.url))return null;
  return {...a,e,frameId:frame.frameTree.frame.id};
}

export async function requireRendererReady(options){
  if(await inspectDormantExactTarget(options))throw unready();
}

/** The caller has already passed the ordinary /open native guard and URL policy. Never invoked by read/bind. */
export async function restoreDormantExactTarget({proof,targetId,requestedUrl,read,command,navigate,inspect,validate,signal=AbortSignal.timeout(20000),pause=ms=>new Promise(r=>setTimeout(r,ms))}){
  const requested=safeHttp(requestedUrl);
  if(!requested)throw unready();
  validate(requested.href);
  const prior=await inspectDormantExactTarget({proof,targetId,read,command,signal,foreground:true});
  if(!prior)return false;
  // Only an explicit request to restore the same recorded URL is admissible.
  if(prior.url.href!==requested.href||typeof prior.frameId!=='string'||!prior.frameId)throw unready();
  const fresh=await inspect({port:9224,targetId,expected:prior.e,capability:'native-gui',signal});
  const fe=checkedEvidence(fresh,targetId,true);
  if(!equalRuntime(prior.e,fe))throw stale();
  const current=await inspectDormantExactTarget({proof:fresh,targetId,read,command,signal,foreground:true});
  if(!current||current.url.href!==requested.href||current.frameId!==prior.frameId||current.ws!==prior.ws)throw stale();
  const window=await command(current.root,'Browser.getWindowForTarget',{targetId},false,signal);
  if(window?.windowId!==fe.cdpWindowId)throw stale();
  signal.throwIfAborted();
  try {
    const result=await navigate(current.ws,{url:requested.href,frameId:current.frameId},signal);
    if(result?.errorText||result?.isDownload||!result?.frameId)throw uncertain('navigate_ack');
    for(let i=0;i<30;i++){
      signal.throwIfAborted();
      const live=await inventory(fe,read,signal);
      if(live.ws!==current.ws)throw uncertain('target_drift');
      const tree=await command(live.ws,'Page.getFrameTree',{},false,signal);
      const committed=safeHttp(tree?.frameTree?.frame?.url);
      if(committed){
        validate(committed.href);
        if(committed.origin!==requested.origin)throw uncertain('origin_changed');
        return true;
      }
      await pause(250);
    }
    throw uncertain('renderer_commit');
  } catch(error) { if(error?.mutationAttempted)throw error;throw uncertain('navigate_or_commit'); }
}

// Fixed CDP operation, only reachable after the checked /open recovery path.
// No arbitrary method, cross-host socket, fallback target or replay.
export function navigateExactPage(socket,params,signal){
  const u=new URL(socket);
  if(u.protocol!=='ws:'||u.hostname!=='127.0.0.1'||u.port!=='9224'||!/^\/devtools\/page\/[a-f0-9]{32}$/i.test(u.pathname)||u.username||u.password||u.search||u.hash||!safeHttp(params?.url)||typeof params?.frameId!=='string')throw stale();
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const ws=new WebSocket(socket);let done=false;
    const finish=(err,value)=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',abort);try{ws.close()}catch{};err?reject(err):resolve(value)};
    const abort=()=>finish(uncertain('navigate_deadline'));
    const timer=setTimeout(abort,10000);signal.addEventListener('abort',abort,{once:true});
    ws.addEventListener('open',()=>ws.send(JSON.stringify({id:1,method:'Page.navigate',params})),{once:true});
    ws.addEventListener('error',()=>finish(uncertain('navigate_socket')),{once:true});
    ws.addEventListener('message',event=>{try{const m=JSON.parse(String(event.data));if(m.id===1)finish(m.error?uncertain('navigate_cdp_error'):null,m.result)}catch{finish(uncertain('navigate_reply'))}});
  });
}

