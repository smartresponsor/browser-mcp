// Explicit, revision-independent observation of an existing target must not steal the
// shared worker's active page or launch a competing browser.
const exactCdpTarget = /^[A-Fa-f0-9]{32}$/;

export function isTargetedReadCapture(route, body) {
  return ['/page-capture', '/page-capture-dom', '/page-capture-form', '/page-viewport', '/page-element-inspect'].includes(route)
    && exactCdpTarget.test(body?.targetId ?? '');
}

export function readPostconditionTargetId(preserveActiveTarget, verifiedTargetId, activeTargetId) {
  return preserveActiveTarget ? verifiedTargetId : (activeTargetId ?? verifiedTargetId);
}

 // A closed Playwright handle can outlive a still-valid CDP target. Only a
 // screenshot-free exact DOM observation may be repeated, once, after reproof.
 export async function withExactDomCaptureRecovery({ enabled, read, recover }) {
   try { return await read(); }
   catch (error) {
     if (!enabled || error?.webStatus ||
         !/Target page, context or browser has been closed/i.test(String(error?.message ?? error))) throw error;
     return recover();
   }
 }

/** A Windows explicit exact rebind replaces only the tab pin, never the browser identity. */
export async function inspectWorkerVisibleTarget({route, body, platform, grantsPolicy, bound, targetId, port, correlationId, background, capability, preserveActiveTarget, inspect, select}) {
  if (grantsPolicy) return grantsPolicy.inspectGrantsTarget({ targetId, expected: preserveActiveTarget ? undefined : bound });
  const explicitRebind = platform === 'win32' && route === '/browser-bind'
    && typeof body?.targetId === 'string' && exactCdpTarget.test(body.targetId) && body.targetId === targetId;
  if (!explicitRebind && bound && targetId && !preserveActiveTarget)
    return inspect({port, targetId, correlationId, expected: bound, background, capability});
  const fresh = await select([port], targetId, correlationId, background, capability);
  if (!explicitRebind || !fresh.ok) return fresh;
  const e = fresh.evidence;
  const stableRuntime = ['host','os','userId','guiSessionId','browserPid','processStartedAt','profile','display','endpoint','browserInstance'];
  if (!e || e.targetId !== targetId || e.os !== 'win32' ||
      (bound && !stableRuntime.every(k => bound[k] != null && bound[k] === e[k]))) {
    return {...fresh, ok:false, status:'WEB_VISIBLE_SESSION_REQUIRED', reason:'VISIBLE_TARGET_IDENTITY_CHANGED',
      cdp_ready:false, native_gui_ready:false, visibility_verified:false, user_interaction_ready:false,
      evidence: e ? {...e,verifiedAt:null} : e,
      states:(fresh.states ?? []).filter(s=>!['CDP_TARGET_BOUND','VISIBLE_TARGET_BOUND','USER_INTERACTION_READY'].includes(s))};
  }
  return fresh;
}

export function shouldCommitWorkerBinding(route, body, before, after, preserveActiveTarget) {
  if (!after?.ok || preserveActiveTarget) return false;
  if (route !== '/browser-bind') return true;
  return body?.ok === true && body?.status === 'WEB_TARGET_BOUND'
    && body?.bound?.targetId === before?.evidence?.targetId
    && after?.evidence?.targetId === before?.evidence?.targetId;
}
