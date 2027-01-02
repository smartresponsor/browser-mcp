// These bounded DOM functions are serialized into the exact, already-admitted
// page. They do not execute caller-supplied JavaScript or click a control.
export function parseScrollRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      !/^[a-f0-9]{32}$/i.test(body.expectedTargetId ?? '') ||
      !/^[a-f0-9]{64}$/i.test(body.expectedPageRevision ?? '') ||
      !/^[a-f0-9]{64}$/i.test(body.expectedFormRevision ?? '') ||
      !['up','down','left','right','top','bottom'].includes(body.direction) ||
      (body.amount !== undefined && (!Number.isInteger(body.amount) || body.amount < 1 || body.amount > 2000)) ||
      (['top','bottom'].includes(body.direction) && body.amount !== undefined) ||
      (body.selector !== undefined && (typeof body.selector !== 'string' || !body.selector.trim() || body.selector.length > 500)))
    return null;
  return {direction:body.direction, amount:body.amount ?? 600, selector:body.selector};
}

// One identity, one CSS selection; no fallback to a different container.
export async function observeViewport({selector, direction, amount} = {}) {
  let node;
  if (selector === undefined) node = document.scrollingElement;
  else {
    let matches; try { matches = document.querySelectorAll(selector); } catch { return {ok:false,status:'WEB_SELECTOR_INVALID'}; }
    if (matches.length !== 1) return {ok:false,status:matches.length?'WEB_FIELD_AMBIGUOUS':'WEB_FIELD_NOT_FOUND'};
    node = matches[0];
  }
  if (!(node instanceof HTMLElement) || !node.isConnected)
    return {ok:false,status:'WEB_SCROLL_CONTAINER_UNAVAILABLE'};
  const root = node === document.scrollingElement;
  const metrics = () => ({
    top: node.scrollTop, left: node.scrollLeft,
    maxTop: Math.max(0,node.scrollHeight-node.clientHeight),
    maxLeft: Math.max(0,node.scrollWidth-node.clientWidth),
    width: node.clientWidth, height: node.clientHeight,
  });
  const before=metrics();
  if (!root) {
    const style=getComputedStyle(node), rect=node.getBoundingClientRect();
    if (style.display==='none'||style.visibility!=='visible'||!rect.width||!rect.height||
        node.closest('[hidden],[inert],[aria-hidden="true"]'))
      return {ok:false,status:'WEB_SCROLL_CONTAINER_UNAVAILABLE'};
    if (!['auto','scroll','overlay'].includes(style.overflowX) && !['auto','scroll','overlay'].includes(style.overflowY))
      return {ok:false,status:'WEB_SCROLL_CONTAINER_NOT_SCROLLABLE'};
  }
  const scope=root?'document':'container';
  if (!direction) return {ok:true,status:'WEB_VIEWPORT_OBSERVED',scope,viewport:before,mutation_attempted:false};
  const y=['up','down','top','bottom'].includes(direction);
  const positive=direction==='down'||direction==='bottom'||direction==='right';
  // Horizontal RTL scrollLeft can be negative: do not guess its coordinate model.
  if (!y && getComputedStyle(node).direction==='rtl')
    return {ok:false,status:'WEB_SCROLL_DIRECTION_UNSUPPORTED',scope,before,mutation_attempted:false};
  const axis=y?'top':'left', max=y?before.maxTop:before.maxLeft;
  const old=before[axis];
  if (!root && !['auto','scroll','overlay'].includes(getComputedStyle(node)[y?'overflowY':'overflowX']))
    return {ok:false,status:'WEB_SCROLL_CONTAINER_NOT_SCROLLABLE',scope,before,mutation_attempted:false};
  if (max===0 || positive&&old>=max-1 || !positive&&old<=1)
    return {ok:true,status:'WEB_SCROLL_BOUNDARY',scope,before,after:before,verified:true,mutation_attempted:false};
  const desired=direction==='top'?0:direction==='bottom'?max:Math.min(max,Math.max(0,old+(positive?amount:-amount)));
  node.scrollTo({top:y?desired:before.top,left:y?before.left:desired,behavior:'instant'});
  // Bound page-side observation to a single, short settle; never retry the scroll.
  await new Promise(resolve=>setTimeout(resolve,80));
  if (!node.isConnected || (selector!==undefined && (document.querySelectorAll(selector).length!==1 || document.querySelector(selector)!==node)))
    return {ok:false,status:'WEB_SCROLL_POSTCONDITION_UNVERIFIED',scope,before,mutation_attempted:true,outcome_unknown:true};
  const after=metrics(), delta=after[axis]-old;
  const verified=positive?delta>0:delta<0;
  return {ok:verified,status:verified?'WEB_SCROLL_VERIFIED':'WEB_SCROLL_POSTCONDITION_UNVERIFIED',scope,before,after,delta,verified,
    mutation_attempted:true,...(verified?{}:{outcome_unknown:true})};
}

export function inspectElementGeometry({selector}) {
  let matches; try { matches=document.querySelectorAll(selector); } catch { return {ok:false,status:'WEB_SELECTOR_INVALID'}; }
  if (matches.length!==1) return {ok:false,status:matches.length?'WEB_FIELD_AMBIGUOUS':'WEB_FIELD_NOT_FOUND'};
  const node=matches[0], rect=node.getBoundingClientRect(), style=getComputedStyle(node);
  const visible=rect.width>0&&rect.height>0&&style.visibility==='visible'&&style.display!=='none'&&Number(style.opacity)>0&&
    !node.closest('[hidden],[inert],[aria-hidden="true"]');
  const x=Math.max(0,rect.left), y=Math.max(0,rect.top), right=Math.min(innerWidth,rect.right), bottom=Math.min(innerHeight,rect.bottom);
  const inViewport=visible&&right>x&&bottom>y;
  const hit=inViewport?document.elementFromPoint((x+right)/2,(y+bottom)/2):null;
  const covered=!!hit&&hit!==node&&!node.contains(hit);
  const disabled=!!node.closest(':disabled,[aria-disabled="true"]');
  const reason=!visible?'HIDDEN':!inViewport?'OUTSIDE_VIEWPORT':disabled?'DISABLED':covered?'COVERED':!hit?'HIT_TEST_UNAVAILABLE':'CENTER_HIT';
  // Structural blocker evidence only; do not return overlay text or input values.
  const blocker=covered?{tag:hit.tagName.toLowerCase(),role:hit.getAttribute('role')?.slice(0,40)??null}:null;
  return {ok:true,status:'WEB_ELEMENT_GEOMETRY_OBSERVED',visible,inViewport,disabled,covered,reason,blocker,
    rect:{x:Math.round(rect.x),y:Math.round(rect.y),width:Math.round(rect.width),height:Math.round(rect.height)},mutation_attempted:false};
}
