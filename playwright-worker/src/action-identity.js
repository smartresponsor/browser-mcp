import { randomUUID } from 'node:crypto';

const contexts = new WeakMap();
export function sessionIdentity(context) {
  if (!context || typeof context !== 'object') throw new TypeError('Browser context required');
  if (!contexts.has(context)) contexts.set(context, randomUUID());
  return contexts.get(context);
}

export function sameActionIdentity(before, after) {
  return Boolean(before && after &&
    typeof before.targetId === 'string' && /^[a-f0-9]{32}$/i.test(before.targetId) &&
    before.targetId === after.targetId &&
    typeof before.browserSessionId === 'string' && before.browserSessionId.length > 0 &&
    before.browserSessionId === after.browserSessionId);
}

export function requireActionIdentity(before, after = before) {
  if (!sameActionIdentity(before, after)) {
    const error = new Error('Exact CDP target or attached browser context identity unavailable or changed.');
    error.webStatus = 'WEB_TARGET_STALE';
    throw error;
  }
}

export function observedControlState(node) {
  return {
    checked: typeof node.checked === 'boolean' ? node.checked : null,
    selected: typeof node.selected === 'boolean' ? node.selected : null,
    ariaChecked: node.getAttribute('aria-checked'),
    ariaPressed: node.getAttribute('aria-pressed'),
    ariaSelected: node.getAttribute('aria-selected'),
    ariaExpanded: node.getAttribute('aria-expanded')
  };
}

export function verifiedClickTransition(before, after) {
  if (!sameActionIdentity(before, after)) return false;
  const urlChanged = typeof before.url === 'string' && before.url.length > 0 &&
    typeof after.url === 'string' && after.url.length > 0 && before.url !== after.url;
  const stateChanged = Boolean(before.controlState && after.controlState &&
    JSON.stringify(before.controlState) !== JSON.stringify(after.controlState));
  // A generic revision change is not action-specific evidence.
  return urlChanged || stateChanged || verifiedModalStep(before,after);
}

export function attemptedActionFailure(kind, correlation) {
  return {
    ok: false, verified: false,
    status: kind === 'submit' ? 'WEB_SUBMIT_POSTCONDITION_UNVERIFIED' : 'WEB_CLICK_POSTCONDITION_UNVERIFIED',
    mutation_attempted: true, externalActionMayHaveOccurred: true,
    outcome_unknown: true, automatic_retry_allowed: false, retrySafe: false,
    correlation, evidence: { kind: 'post-action-observation-unavailable' },
    recommendedAction: 'Reconcile the existing external outcome. Do not automatically repeat the action.'
  };
}

// Observe only a named dialog's unique semantic progress indicator. This
// function executes in the target document; never returns form values or text.
export function modalStepObservation(value) {
  const element=value?.nodeType===1?value:null;
  const anchor=value?.anchor??null;
  const doc=element?.ownerDocument??document;
  const visible=n=>{const s=getComputedStyle(n),b=n.getBoundingClientRect();return n.isConnected&&s.display!=='none'&&s.visibility==='visible'&&b.width>0&&b.height>0;};
  const dialogs=[...doc.querySelectorAll('dialog,[role="dialog"]')].filter(visible);
  if(dialogs.length!==1)return null;
  const dialog=dialogs[0];
  const key=dialog.id?'id:'+dialog.id:dialog.getAttribute('aria-labelledby')?'labelledby:'+dialog.getAttribute('aria-labelledby'):null;
  if(!key||key.length>200||(anchor&&key!==anchor))return null;
  let direction=null;
  if(element){
    const control=element.closest('button,[role="button"]');
    if(!control||!dialog.contains(control)||!visible(control)||control.disabled===true||control.getAttribute('aria-disabled')==='true'||control.type==='submit')return null;
    const label=(control.getAttribute('aria-label')||control.innerText||'').replace(/\s+/g,' ').trim();
    if(/^(Next|Continue)$/i.test(label))direction='forward';
    else if(/^Back$/i.test(label))direction='back';
    else return null;
  }
  const bars=[...dialog.querySelectorAll('progress,[role="progressbar"]')].filter(visible);
  if(bars.length!==1)return null;
  const bar=bars[0],native=bar.tagName==='PROGRESS';
  const labelled=bar.getAttribute('aria-labelledby')?.split(/\s+/).map(id=>doc.getElementById(id)?.textContent??'').join(' ')||'';
  const semantic=(bar.getAttribute('aria-label')||labelled).replace(/\s+/g,' ').trim();
  if(!semantic||/upload|download|loading|sync|processing/i.test(semantic)||!/(?:step|complet(?:e|ion)|application progress)/i.test(semantic))return null;
  const progressKind=/step/i.test(semantic)?'step':'completion';
  const raw=[native?'0':bar.getAttribute('aria-valuemin'),native?bar.getAttribute('max'):bar.getAttribute('aria-valuemax'),native?bar.getAttribute('value'):bar.getAttribute('aria-valuenow')];
  if(raw.some(x=>typeof x!=='string'||!/^\d+(?:\.\d+)?$/.test(x)))return null;
  const [min,max,now]=raw.map(Number);
  if(![min,max,now].every(Number.isFinite)||min>=max||now<min||now>max)return null;
  return {anchor:key,progressKind,min,max,now,...(direction?{direction}:{})};
}
export function verifiedModalStep(before,after){
  const a=before?.modalStep,b=after?.modalStep;
  if(!a||!b||!a.anchor||a.anchor!==b.anchor||!a.progressKind||a.progressKind!==b.progressKind||a.min!==b.min||a.max!==b.max||
     ![a.min,a.max,a.now,b.now].every(Number.isFinite)||a.min>=a.max||a.now<a.min||a.now>a.max||b.now<a.min||b.now>a.max)return false;
  return a.direction==='forward'?b.now>a.now:a.direction==='back'?b.now<a.now:false;
}
