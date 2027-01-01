// Verify the effect of a click that opened a same-origin popup rather than
// navigating its opener. The event is observed only during this click.
export function observeClickPopup(opener,getTargetId) {
  const opened=[];
  const onPopup=page=>opened.push(page);
  opener.on('popup',onPopup);
  let closed=false;
  let origin;try{origin=new URL(opener.url()).origin;}catch{origin=null;}
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  return {
    async prove({timeoutMs=2500}={}){
      const until=Date.now()+Math.min(Math.max(timeoutMs,0),5000);
      if(!origin)return null;
      try{if(new URL(opener.url()).origin!==origin)return null;}catch{return null;}
      do{
        if(opened.length>1)return null;
        const p=opened[0];
        if(p){
          try{
            if(p.isClosed()||p.context()!==opener.context()||await p.opener()!==opener)return null;
            const url=new URL(p.url());
            if(url.origin===origin&&/^https?:$/.test(url.protocol)){
              const [openerId,targetId]=await Promise.all([getTargetId(opener),getTargetId(p)]);
              if(/^[a-f0-9]{32}$/i.test(openerId)&&/^[a-f0-9]{32}$/i.test(targetId)&&openerId!==targetId&&
                 !p.isClosed()&&new URL(p.url()).origin===origin&&opened.length===1){
                return {openerTargetId:openerId,targetId,sameOrigin:true};
              }
            }else if(url.href!=='about:blank')return null;
          }catch{return null;}
        }
        if(Date.now()>=until)break;
        await wait(100);
      }while(true);
      return null;
    },
    dispose(){if(!closed){closed=true;opener.off('popup',onPopup);}}
  };
}
