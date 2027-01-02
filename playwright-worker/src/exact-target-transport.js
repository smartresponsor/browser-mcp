import { revisionError } from './revision-contract.js';

// Exact, already admitted target scope for a shared browser. Playwright's
// root auto-attach normally waits for every persisted/suspended tab. Translate
// only its first root subscription to the real flat CDP attach for the exact
// target; Chromium returns the actual response and attachedToTarget event.
// No fabricated target data or renderer events. Session-level auto-attach
// remains untouched for child frames of that target.
export function exactTargetWireCommand(message, targetId, state) {
  const { method, params={}, sessionId } = message;
  if (!sessionId && method === 'Target.setAutoAttach') {
    if (state.initialized || params.autoAttach !== true ||
        params.waitForDebuggerOnStart !== true || params.flatten !== true)
      throw new Error('Unexpected root auto-attach command');
    state.initialized=true;
    return { id: message.id, method:'Target.attachToTarget', params:{targetId,flatten:true} };
  }
  if (method === 'Target.attachToTarget' && params.targetId !== targetId)
    throw new Error('Exact attachment target mismatch');
  if (['Target.createTarget','Target.closeTarget','Browser.close','Target.disposeBrowserContext','Target.createBrowserContext'].includes(method))
    throw new Error('Exact attachment cannot change browser target inventory');
  if (['Target.activateTarget','Target.getTargetInfo','Browser.getWindowForTarget'].includes(method) &&
      params.targetId !== undefined && params.targetId !== targetId)
    throw new Error('Exact attachment target mismatch');
  return message;
}

export function exactTargetEventAllowed(message, targetId, sessions) {
  if (message.method !== 'Target.attachedToTarget') return true;
  const { sessionId, targetInfo }=message.params??{};
  if (typeof sessionId!=='string' || !targetInfo) return false;
  if (targetInfo.type==='browser' && !message.sessionId) {
    sessions.set(sessionId,'browser');
    return true;
  }
  if (targetInfo.type==='page') {
    if (targetInfo.targetId !== targetId) return false;
    sessions.set(sessionId,'exact');
    return true;
  }
  // Nested renderer/worker sessions only arise beneath an admitted page session.
  if (message.sessionId && sessions.get(message.sessionId)==='exact') {
    sessions.set(sessionId,'exact');
    return true;
  }
  return false;
}

export async function openExactTargetTransport(wsUrl, targetId, timeoutMs, Socket=WebSocket) {
  if (!/^[a-f0-9]{32}$/i.test(targetId??'')) throw revisionError('WEB_TARGET_STALE','Exact target identity unavailable.');
  const socket=new Socket(wsUrl);
  await new Promise((resolve,reject)=>{
    const cleanup=()=>{clearTimeout(timer);socket.removeEventListener('open',opened);socket.removeEventListener('error',failed);socket.removeEventListener('close',failed);};
    const opened=()=>{cleanup();resolve()};
    const failed=()=>{cleanup();try{socket.close()}catch{}reject(new Error('Exact target WebSocket handshake failed'));};
    const timer=setTimeout(()=>{cleanup();try{socket.close()}catch{}reject(new DOMException('Exact target WebSocket deadline','TimeoutError'));},timeoutMs);
    socket.addEventListener('open',opened,{once:true});
    socket.addEventListener('error',failed,{once:true});
    socket.addEventListener('close',failed,{once:true});
  });
  const state={initialized:false};
  const sessions=new Map();
  let violation=false;
  const transport={
    send(message) {
      try { socket.send(JSON.stringify(exactTargetWireCommand(message,targetId,state))); }
      catch { violation=true; transport.close(); }
    },
    close(){try{if(socket.readyState<2)socket.close()}catch{}},
    onmessage:undefined,
    onclose:undefined,
    get violated(){return violation},
  };
  socket.addEventListener('message',event=>{
    try{
      const message=JSON.parse(event.data);
      if(!exactTargetEventAllowed(message,targetId,sessions)){violation=true;transport.close();return;}
      transport.onmessage?.(message);
    }catch{violation=true;transport.close();}
  });
  socket.addEventListener('close',()=>transport.onclose?.(violation?'Exact target scope changed':'CDP disconnected'));
  socket.addEventListener('error',()=>transport.close());
  return transport;
}
