// Isolated documents receive only scoped data. No direct storage access.
var VprokPrefs = (() => {
  const read = async (kind:string,origin?:string) => {
    try {
      const value=await chrome.runtime.sendMessage({type:'vprokPrefs',kind,origin});
      if(value) return value;
    } catch {}
    return {remember:false,resumePaused:false};
  };
  function listen(callback:(change:Record<string,boolean>)=>void) {
    chrome.runtime.onMessage.addListener((msg,sender)=>{
      if (msg?.type==='vprokChanged' && sender.id===chrome.runtime.id) callback(msg);
    });
  }
  function election(change:(enabled:boolean,id?:string,share?:number,disconnected?:boolean)=>void,signal?:AbortSignal) {
    let port:chrome.runtime.Port, last:string, sentAt=0, stopped=false;
    let enabled=false, hybrid=false;
    const outstanding=new Set<number>();
    const lengthOf=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'byteLength').get;
    // Use the elected document's extension port. Forward only bounded video
    // blocks and numeric IDs. The page cannot choose a path, tab or origin.
    document.addEventListener('vprok:disk',event=>{
      if(!enabled || !hybrid || !port || stopped || chrome.extension?.inIncognitoContext)return;
      const {op,id,seq,data}=event.detail||{};
      if(!['put','get','clear','drop'].includes(op) || !Number.isSafeInteger(id) ||
          !Number.isSafeInteger(seq))return;
      try{
        if(op==='put' || op==='get'){
          if(seq<1 || outstanding.size>=4 || outstanding.has(seq))return;
          // ArrayBuffers supplied by another JS world can have a different prototype.
          const size=op==='put'?lengthOf.call(data):0;
          if(op==='put' && (!size || size>16777216))return;
          outstanding.add(seq);
        }else if(seq!==0)return;
        port.postMessage({disk:{op,id,seq,data:op==='put'?data:undefined}});
      }catch{outstanding.delete(seq)}
    },{signal});
    function close() {
      stopped=true;
      port?.disconnect();
      port=null;
    }
    signal?.addEventListener('abort',close);
    return (score:number,info:Partial<Vote>={})=>{
      if(stopped || !score && !port) return;
      if(!port){
        try {
          port=chrome.runtime.connect({name:'vprok-player'});
          port.onMessage.addListener(msg=>{
            if(msg.disk){
              if(!outstanding.delete(msg.seq))return;
              document.dispatchEvent(new CustomEvent('vprok:disk-result',{detail:msg}));
              return;
            }
            enabled=msg.enabled===true;
            change(enabled,msg.documentId,msg.budget);
          });
          port.onDisconnect.addListener(()=>{
            outstanding.clear();
            enabled=false;
            port=null;
            last=undefined;
            // Defer re-election to the next monitor tick. Immediate reconnects
            // can loop if Chrome has withdrawn permission for this document.
            if (!stopped) change(false,undefined,0,true);
          });
        } catch { return; }
      }
      const message={score,...info};
      hybrid=info.hybrid===true && !!score && !!info.limit;
      const state=JSON.stringify(message);
      if(last===state && (!score || Date.now()-sentAt<20000))return;
      last=state;
      sentAt=Date.now();
      try { port.postMessage(message); } catch { port=null; last=undefined; }
    };
  }
  function language(callback:(lang:string)=>void){
    async function update(){
      const prefs=await read('language');
      const lang=prefs.language==='auto' || !prefs.language ?
        chrome.i18n?.getUILanguage?.().split('-')[0] || 'ru' : prefs.language;
      callback(lang==='ru'?'ru':'en');
    }
    listen(change=>{if(change.language)update()});
    update();
  }
  return {read,listen,election,language};
})();
