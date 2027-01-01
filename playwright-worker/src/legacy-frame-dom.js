// Visible, bounded, same-origin traversal for legacy FRAMESET and iframe applications.
// Never reads form values or cross-origin documents. New frame links omit token-bearing query/fragment.
export function collectLegacyFrameDom(options={}) {
  const root = document;
  const origin = location.origin;
  const text = (value,max=240)=>String(value||'').replace(/\s+/g,' ').trim().slice(0,max);
  const result={text:'',links:[],identifiers:[],findControls:[],items:[],clickables:[],frames:[]};
  const visited=new Set();
  let remaining=16000;
  const visible=(node,doc)=>{
    if(!node||!node.isConnected)return false;
    const style=doc.defaultView?.getComputedStyle(node);
    const rect=node.getBoundingClientRect();
    return !!style&&style.display!=='none'&&style.visibility!=='hidden'&&style.visibility!=='collapse'&&rect.width>0&&rect.height>0;
  };
  const allowedHref=(a,isRoot)=>{
    const raw=String(a.href||'');
    if(!/^https?:\/\//.test(raw))return '';
    if(isRoot)return raw;
    try{const u=new URL(raw);return u.origin===origin?u.origin+u.pathname:'';}catch{return '';}
  };
  const limit=(arr,max,items)=>{for(const item of items){if(arr.length>=max)break;arr.push(item);}};
  const walk=(doc,framePath,depth)=>{
    if(!doc||visited.has(doc)||depth>8||visited.size>=24)return;
    try{if(doc.defaultView?.location.origin!==origin)return;}catch{return;}
    visited.add(doc);
    const isRoot=framePath.length===0, path=framePath.slice();
    const piece=text(doc.body?.innerText,remaining);
    if(piece&&remaining>0){result.text+=(result.text?' ':'')+piece;remaining=Math.max(0,16000-result.text.length);}
    if(!isRoot)result.frames.push({framePath:path,textLength:piece.length});
    if(options.details!==false){
      const scope=isRoot?{}:{framePath:path};
      const all=(selector,max)=>Array.from(doc.querySelectorAll(selector)).filter(x=>isRoot||visible(x,doc)).slice(0,max);
      limit(result.links,350,all('a[href]',350).map(a=>({...scope,text:text(a.innerText||a.textContent),href:allowedHref(a,isRoot)})).filter(x=>x.href));
      limit(result.identifiers,250,all('[data-id],[data-item-id],[data-auction-id],[data-lot-id]',250).map(x=>({...scope,tag:x.tagName.toLowerCase(),values:Object.fromEntries(['data-id','data-item-id','data-auction-id','data-lot-id'].filter(k=>x.hasAttribute(k)).map(k=>[k,text(x.getAttribute(k),160)]))})));
      limit(result.findControls,80,all('input,button,[role=searchbox]',80).map(x=>({...scope,tag:x.tagName.toLowerCase(),type:x.getAttribute('type'),placeholder:text(x.getAttribute('placeholder')),ariaLabel:text(x.getAttribute('aria-label')),label:text(x.innerText||x.textContent)})));
      limit(result.items,160,all('article,[data-testid],li',160).map(x=>({...scope,tag:x.tagName.toLowerCase(),testId:text(x.getAttribute('data-testid'),120),text:text(x.innerText||x.textContent,650),links:Array.from(x.querySelectorAll('a[href]')).slice(0,5).map(a=>allowedHref(a,isRoot)).filter(Boolean)})).filter(x=>x.text));
      if(!isRoot)limit(result.clickables,200,all('a,button,[role=link],[role=button]',200).map(x=>({framePath:path,tag:x.tagName.toLowerCase(),id:text(x.id,120),text:text(x.innerText||x.textContent||x.getAttribute('aria-label')||x.getAttribute('title'))})).filter(x=>x.text));
    }
    Array.from(doc.querySelectorAll('frame,iframe')).slice(0,24).forEach((f,i)=>{
      try{if(visible(f,doc)&&f.contentDocument)walk(f.contentDocument,path.concat(i),depth+1);}catch{/* not same-origin */}
    });
  };
  walk(root,[],0);
  result.text=result.text.slice(0,16000);
  return result;
}

// Resolve only a unique, visible, non-final text navigation control in an owned
// same-origin nested frame. No broad selectors, cross-origin frames, or nth guesses.
export async function uniqueNestedNavigation(target,text,guard,classifyFinal) {
  const origin=new URL(target.url()).origin;
  const found=[];
  for(const frame of target.frames()){
    if(frame===target.mainFrame())continue;
    let cur=frame,eligible=true;
    while(cur&&cur!==target.mainFrame()){
      try{
        if(new URL(cur.url()).origin!==origin){eligible=false;break;}
        const element=await cur.frameElement();
        try{if(!await element.isVisible()){eligible=false;break;}}finally{await element.dispose();}
      }catch{eligible=false;break;}
      cur=cur.parentFrame();
    }
    if(!eligible||cur!==target.mainFrame())continue;
    const locator=frame.locator('a,button,[role="link"],[role="button"]').filter({hasText:text});
    const count=Math.min(await locator.count(),100);
    for(let i=0;i<count;i++){
      const item=locator.nth(i);
      if(!await item.isVisible()||!await item.isEnabled())continue;
      const meta=await item.evaluate(x=>({tag:x.tagName.toLowerCase(),type:(x.getAttribute('type')||'').toLowerCase(),text:String(x.innerText||x.textContent||x.getAttribute('aria-label')||x.getAttribute('title')||'').replace(/\s+/g,' ').trim(),name:x.getAttribute('name')||'',id:x.id||'',ariaLabel:x.getAttribute('aria-label')||'',formOwned:!!x.closest('form')}));
      if(meta.text!==text)continue;
      if(meta.formOwned||meta.type==='submit'||classifyFinal(meta)||/delete|withdraw|purchase|payment|power off|power cycle|reset|format|erase|reboot|shutdown|submit|confirm/i.test(meta.text))continue;
      found.push({frame,item});
      if(found.length>1)return null;
    }
  }
  if(found.length!==1)return null;
  const {frame,item}=found[0];
  if(new URL(frame.url()).origin!==origin)return null;
  await guard(frame);
  return item;
}

// An explicitly requested exact-target screenshot, directly in MCP's result.
// Never reads arbitrary local paths, never returns an unbounded image.
export async function boundedInlineScreenshot(target,expectedTargetId,getIdentity) {
  if(!/^[a-f0-9]{32}$/i.test(expectedTargetId||'')||await getIdentity(target)!==expectedTargetId)return null;
  for(const quality of [60,35,20]){
    if(target.isClosed()||await getIdentity(target)!==expectedTargetId)return null;
    const raw=await target.screenshot({type:'jpeg',quality,fullPage:false,scale:'css'});
    if(target.isClosed()||await getIdentity(target)!==expectedTargetId)return null;
    if(!Buffer.isBuffer(raw)||raw.length<3||raw[0]!==255||raw[1]!==216||raw[2]!==255)throw Error('WEB_SCREENSHOT_FORMAT_INVALID');
    if(raw.length<=128*1024)return {mimeType:'image/jpeg',dataBase64:raw.toString('base64'),bytes:raw.length};
  }
  return null;
}
