// A zero-sized native radio can be a legitimate visually styled control.
// Admit only a unique, visible HTML label with a browser-proven association;
// never click an inferred text element, use force, or set checked in JS.
import { revisionError } from './revision-contract.js';

export function inspectAssociatedRadio(node) {
  const normalize = v => String(v || '').replace(/\s+/g, ' ').trim();
  const visible = el => {
    if (!el?.isConnected) return false;
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    return s.display !== 'none' && s.visibility === 'visible' && Number(s.opacity) > 0 &&
      s.pointerEvents !== 'none' && r.width > 0 && r.height > 0 &&
      !el.closest('[hidden],[inert],[aria-hidden="true"]');
  };
  if (node?.tagName !== 'INPUT' || node.type !== 'radio' || !node.name || !node.id) return null;
  const root = node.getRootNode();
  const scope = node.closest('fieldset');
  if (!scope || !scope.isConnected || scope.closest('[hidden],[inert],[aria-hidden="true"]')) return null;
  const all = [...root.querySelectorAll('input[type="radio"]')].filter(n => n.name === node.name && n.form === node.form);
  if (all.length < 2 || all.length > 100 || all.some(n => n.closest('fieldset') !== scope)) return null;
  const options = [];
  for (const n of all) {
    if (!n.id || root.querySelectorAll('[id="' + CSS.escape(n.id) + '"]').length !== 1 ||
      n.matches(':disabled') || n.getAttribute('aria-disabled') === 'true' || n.getAttribute('aria-readonly') === 'true') return null;
    const labels = [...(n.labels || [])].filter(l => l.control === n && l.htmlFor === n.id && visible(l));
    if (labels.length !== 1) return null;
    const label = labels[0];
    if (label.closest('button,a,[role=button]') || label.querySelector('a,button,[role=button],input,select,textarea')) return null;
    // A textless graphical label may have its option text in a separate
    // sibling of the input/label wrapper. Only a narrow single-radio row
    // within this fieldset is accepted, never surrounding question text.
    let text = normalize(label.innerText);
    if (!text) {
      const wrapper = n.parentElement, row = wrapper?.parentElement;
      if (!row || row === scope || label.parentElement !== wrapper ||
        row.querySelectorAll('input,textarea,select,button,a,[role="button"],[contenteditable]').length !== 1 ||
        row.children.length !== 2 || !row.contains(label)) return null;
      const description = [...row.children].find(el => el !== wrapper);
      if (!description || !visible(description)) return null;
      text = normalize(description.innerText);
    }
    if (!text || text.length > 1200) return null;
    options.push({ id:n.id, label:text, value:String(n.value), checked:!!n.checked });
  }
  if (new Set(options.map(x=>x.id)).size !== options.length ||
      new Set(options.map(x=>x.label)).size !== options.length ||
      options.filter(x=>x.checked).length > 1) return null;
  return {kind:'associated-label',anchorId:node.id,groupName:node.name,options};
}

const identity = evidence => evidence && JSON.stringify({
  kind:evidence.kind, anchorId:evidence.anchorId, groupName:evidence.groupName,
  options:evidence.options.map(({id,label,value})=>({id,label,value}))
});
export async function chooseAssociatedRadio(locator, value, expected) {
  const initial = await locator.evaluate(inspectAssociatedRadio);
  if (!initial || identity(initial)!==identity(expected)) throw revisionError('WEB_FORM_REVISION_STALE','Associated radio identity changed; capture the current form.');
  let matches;
  if (value===true || value===1) {
    // Boolean true selects this captured input, not the first matching radio.
    matches=initial.options.filter(x=>x.id===initial.anchorId);
  } else if (typeof value==='string' && value.trim()) {
    matches=initial.options.filter(x=>x.label===value.trim()||x.value===value.trim());
  } else {
    throw revisionError('WEB_CONTROL_UNSUPPORTED','A radio can only be selected by true or an exact option label/value.');
  }
  if (matches.length!==1) throw revisionError(matches.length?'WEB_FIELD_AMBIGUOUS':'WEB_FIELD_NOT_FOUND','Associated radio option must match exactly once within its native group.');
  const selected=matches[0];
  if (!selected.checked) {
    const handle=await locator.evaluateHandle((node, pick)=>{
      const root=node.getRootNode(), fieldset=node.closest('fieldset');
      const xs=[...root.querySelectorAll('input[type="radio"]')].filter(n=>n.id===pick.id && n.name===node.name && n.form===node.form && n.closest('fieldset')===fieldset);
      if(xs.length!==1 || xs[0].matches(':disabled') || xs[0].getAttribute('aria-disabled')==='true')return null;
      const labels=[...xs[0].labels].filter(l=>l.control===xs[0]&&l.htmlFor===xs[0].id&&l.isConnected);
      return labels.length===1?labels[0]:null;
    },selected);
    try {
      const label=handle.asElement();
      if(!label)throw revisionError('WEB_FIELD_NOT_FOUND','Associated label no longer identifies the intended native radio.');
      // Normal native click with Playwright actionability/hit testing; no force.
      await label.click({timeout:5000});
    } finally { await handle.dispose(); }
  }
  const after=await locator.evaluate(inspectAssociatedRadio);
  if(!after || identity(after)!==identity(expected) || after.options.filter(x=>x.checked).length!==1 || !after.options.find(x=>x.id===selected.id)?.checked)
    throw revisionError('WEB_VALIDATION_FAILED','Radio checked-state transition could not be verified; do not replay.');
  return {semanticType:'radio',groupSelection:true,requested:value,actual:selected.value,actualLabel:selected.label,optionMatch:'exact-associated-label',selectionVerified:true};
}
