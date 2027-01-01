// Metadata-only iDRAC8 KVM launch observer. No credential, URL, payload, certificate
// override, browser focus, dialog response, or server input is performed here.
const idPattern=/^[a-f0-9]{32}$/i;
const records=new WeakMap();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function originOf(url){try{return new URL(url).origin}catch{return null}}
export function isIdracLaunch({text,selector,nth,title,url}){
  return text==='Launch' && !selector && nth===0 &&
    /^idrac-[A-Za-z0-9]+ - iDRAC8 - (?:Summary|Console)$/i.test(title??'') &&
    typeof url==='string' && url.startsWith('https://');
}
export function kvmSocketMatches(url,origin){
  try{const u=new URL(url),o=new URL(origin);return u.protocol==='wss:'&&u.hostname===o.hostname&&u.port==='5900'&&!u.username&&!u.password}catch{return false}
}
export function classifyKvmLog(args){
  const cats=new Set();
  for(const v of (args??[]).slice(0,12)){
    const s=typeof v==='string'?v.slice(0,512):'';
    if(/dialog.*certificate|certificate acceptance|certificate validation/i.test(s))cats.add('CERT_DIALOG');
    if(/ERR_CERT|certificate.*(?:error|failed|timed out)/i.test(s))cats.add('CERT_ERROR');
    if(/close websocket|websocket.*closed/i.test(s))cats.add('WS_CLOSE');
    if(/websocket.*(?:error|failed)/i.test(s))cats.add('WS_ERROR');
    if(/timeout|timed out/i.test(s))cats.add('TIMEOUT');
  }
  return [...cats];
}
export function classifyKvmObservation({handshake,frames,canvas,categories,closed}){
  if(!closed&&handshake===101&&frames>0&&canvas?.visible===true&&canvas?.nonUniform===true)return 'WEB_KVM_VIDEO_FRAME_OBSERVED';
  if(categories.includes('CERT_DIALOG')||categories.includes('CERT_ERROR'))return 'WEB_KVM_CERTIFICATE_FLOW_OBSERVED';
  if(closed||categories.includes('WS_CLOSE'))return 'WEB_KVM_WEBSOCKET_CLOSED';
  if(handshake===101||frames>0)return 'WEB_KVM_TRANSPORT_OBSERVED_VIDEO_UNVERIFIED';
  return 'WEB_KVM_VIDEO_UNVERIFIED';
}
async function sampleCanvas(page){
  try{return await page.evaluate(()=>{
    const c=document.querySelector('canvas#kvmCanvas');
    if(!c||!c.getClientRects().length||!c.width||!c.height||c.width*c.height>10000000)return {visible:false,nonUniform:false};
    const tmp=document.createElement('canvas');tmp.width=32;tmp.height=32;
    const ctx=tmp.getContext('2d',{willReadFrequently:true});
    if(!ctx)return {visible:true,nonUniform:false};
    ctx.drawImage(c,0,0,32,32);
    const d=ctx.getImageData(0,0,32,32).data;
    let different=0,opaque=0;
    for(let i=0;i<d.length;i+=4){if(d[i+3]>240)opaque++;if(Math.abs(d[i]-d[0])+Math.abs(d[i+1]-d[1])+Math.abs(d[i+2]-d[2])+Math.abs(d[i+3]-d[3])>24)different++;}
    return {visible:true,nonUniform:opaque>32&&different>16};
  })}catch{return {visible:false,nonUniform:false}}
}
export function recentKvmDiagnostic(page,targetId,origin){
  const q=records.get(page);
  if(!q||q.targetId!==targetId||q.origin!==origin||Date.now()-q.observedAt>180000)return undefined;
  const {origin:_,...safe}=q;return safe;
}
export async function observeIdracKvmLaunch(opener,getTargetId){
  const origin=originOf(opener.url()),ctx=opener.context(),openerId=await getTargetId(opener);
  if(!origin||!idPattern.test(openerId))return null;
  let stopped=false,ambiguous=false,viewer=null,session=null,setup=null,source=null;
  let handshake=null,frames=0,closed=false,dialog=false,wsObserved=false;
  const categories=new Set(),sockets=new Set(),listeners=[];
  const add=(ev,fn)=>{session.on(ev,fn);listeners.push([ev,fn])};
  const eligible=p=>!p.isClosed()&&p.context()===ctx&&(originOf(p.url())===origin||p.url()==='about:blank');
  async function attach(p,kind){
    if(stopped||!eligible(p)||await p.opener()!==opener||stopped)return;
    if(viewer&&viewer!==p){ambiguous=true;return}
    if(viewer)return;
    viewer=p;source=kind;
    try{
      const s=await ctx.newCDPSession(p);
      if(stopped){await s.detach().catch(()=>{});return}
      session=s;
      const same=()=>!stopped&&!p.isClosed()&&originOf(p.url())===origin;
      add('Runtime.consoleAPICalled',e=>{if(same())for(const k of classifyKvmLog(e.args?.map(a=>typeof a.value==='string'?a.value:'')))categories.add(k)});
      add('Log.entryAdded',e=>{if(same())for(const k of classifyKvmLog([e.entry?.text]))categories.add(k)});
      add('Page.javascriptDialogOpening',e=>{if(same()&&/certificate/i.test(String(e.message??'').slice(0,512))){dialog=true;categories.add('CERT_DIALOG')}});
      add('Network.webSocketCreated',e=>{if(same()&&kvmSocketMatches(e.url,origin)&&sockets.size<16){sockets.add(e.requestId);wsObserved=true}});
      add('Network.webSocketHandshakeResponseReceived',e=>{if(same()&&sockets.has(e.requestId))handshake=Number.isInteger(e.response?.status)?e.response.status:null});
      add('Network.webSocketFrameReceived',e=>{if(same()&&sockets.has(e.requestId))frames=Math.min(frames+1,1000000)});
      add('Network.webSocketClosed',e=>{if(same()&&sockets.has(e.requestId))closed=true});
      add('Network.webSocketFrameError',e=>{if(same()&&sockets.has(e.requestId))categories.add('WS_ERROR')});
      // Console may replay historical entries. They are evidence of the viewer's
      // certificate flow, never proof that a new connection just succeeded.
      await Promise.allSettled(['Network.enable','Runtime.enable','Log.enable','Page.enable'].map(m=>s.send(m)));
    }catch{categories.add('OBSERVATION_UNAVAILABLE')}
  }
  const onPopup=p=>{void attach(p,'popup').catch(()=>categories.add('OBSERVATION_UNAVAILABLE'))};
  opener.on('popup',onPopup);
  // A vendor may reuse its named popup instead of emitting a new popup event.
  // Observe only an existing same-origin viewer proved to share the exact opener.
  setup=(async()=>{
    const candidates=[];
    for(const p of ctx.pages().filter(p=>p!==opener&&eligible(p)&&originOf(p.url())===origin).slice(0,16)){
      try{if(await p.opener()===opener&&/^idrac-[^,]+, PowerEdge [^,]+, User:/i.test(await p.title()))candidates.push(p)}catch{}
    }
    if(candidates.length>1){ambiguous=true;return}
    if(candidates.length===1)await attach(candidates[0],'existing-viewer');
  })().catch(()=>categories.add('OBSERVATION_UNAVAILABLE'));
  const ready=Promise.race([setup,sleep(750)]);
  return {
    ready,
    async finish({timeoutMs=5500}={}){
      const until=Date.now()+Math.min(Math.max(timeoutMs,0),12000);
      let canvas={visible:false,nonUniform:false};
      do{
        if(ambiguous)break;
        if(viewer&&originOf(viewer.url())===origin){
          canvas=await Promise.race([sampleCanvas(viewer),sleep(550).then(()=>({visible:false,nonUniform:false}))]);
          if(!closed&&handshake===101&&frames>0&&canvas.nonUniform)break;
          if(closed&&categories.has('CERT_DIALOG'))break;
        }
        if(Date.now()>=until)break;
        await sleep(150);
      }while(true);
      const targetId=viewer&&!viewer.isClosed()&&!ambiguous?await Promise.race([getTargetId(viewer).catch(()=>null),sleep(500).then(()=>null)]):null;
      if(!idPattern.test(targetId??'')||targetId===openerId||!viewer||viewer.isClosed()||originOf(viewer.url())!==origin){
        return {status:'WEB_KVM_VIEWER_UNVERIFIED',targetId:null,videoVerified:false,automaticRetryAllowed:false};
      }
      const labels=[...categories].sort();
      const status=classifyKvmObservation({handshake,frames,canvas,categories:labels,closed});
      const receipt={status,targetId,openerTargetId:openerId,source,handshakeStatus:handshake,webSocketObserved:wsObserved,framesReceived:frames,webSocketClosed:closed,nativeCertificateDialog:dialog,canvasVisible:canvas.visible,canvasNonUniform:canvas.nonUniform,logCategories:labels,videoVerified:status==='WEB_KVM_VIDEO_FRAME_OBSERVED',automaticRetryAllowed:false,observedAt:Date.now(),origin};
      records.set(viewer,receipt);const {origin:_,...safe}=receipt;return safe;
    },
    async dispose(){stopped=true;opener.off('popup',onPopup);if(session){for(const [e,f] of listeners)session.off(e,f);await Promise.race([session.detach().catch(()=>{}),sleep(500)])}}
  };
}
