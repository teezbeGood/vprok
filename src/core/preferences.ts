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
          port.onMessage.addListener(msg=>change(msg.enabled===true,msg.documentId,msg.budget));
          port.onDisconnect.addListener(()=>{
            port=null;
            last=undefined;
            // Defer re-election to the next monitor tick. Immediate reconnects
            // can loop if Chrome has withdrawn permission for this document.
            if (!stopped) change(false,undefined,0,true);
          });
        } catch { return; }
      }
      const message={score,...info};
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
