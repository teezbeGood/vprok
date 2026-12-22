// Executed in the isolated world. Never export iframe or media URLs.
function eligibleDocument(expected:string) {
  if (location.origin !== expected || globalThis.origin !== expected) return false;
  if (window === top) return true;
  if (!Array.from(location.ancestorOrigins).every(parent=>parent===expected)) return false;
  if (!window.innerWidth || !window.innerHeight) return false;
  return !!document.querySelector('video,media-player,media-provider,media-controller,hls-video,mux-player,mux-video,video-js');
}

async function attachPlayerDocuments(tabId:number, expected:string) {
  const probe = (target:chrome.scripting.InjectionTarget)=>chrome.scripting.executeScript({target,func:eligibleDocument,args:[expected]});
  // Some pages contain inaccessible third-party frames. A restricted probe
  // must not prevent a user-initiated connection to the top document.
  const results = await probe({tabId,allFrames:true}).catch(()=>probe({tabId}));
  const eligible = results.filter(d=>d.result===true && d.documentId);
  if (!eligible.some(d=>d.frameId===0)) throw Error('Navigation');
  const attached=await Promise.allSettled(eligible.map(async d=>{
    const target={tabId,documentIds:[d.documentId]};
    await chrome.scripting.executeScript({target,world:'MAIN',files:['player.js']});
    await chrome.scripting.executeScript({
      target,files:['session.js','preferences.js','settings.js','monitor.js']
    });
  }));
  if (!attached.some(r=>r.status==='fulfilled')) throw Error('No document');
}

globalThis.vprokAccess = (() => {
  let persistent=false, busy=false;
  function request(action:'status'|'on'|'off') {
    return chrome.runtime.sendMessage({type:'access',action,origin:siteOrigin,tabId});
  }
  function display(active:boolean) {
    const always=byId('always') as HTMLButtonElement, off=byId('disconnect') as HTMLButtonElement;
    always.hidden=!siteOrigin || !!privateTab || persistent;
    off.hidden=!siteOrigin || (!active && !persistent);
    off.textContent=t(persistent?'off':'detach');
    byId('automatic').hidden=!persistent;
    for (const button of [connect,always,off]) button.disabled=busy;
  }
  async function act(action:'once'|'on'|'off') {
    if (busy) return;
    busy=true;
    error='';
    display(connected);
    try {
      if (action==='on') {
        // Chrome requires the permission request directly inside a user gesture.
        const host=new URL(siteOrigin).hostname;
        if (host.includes('*')) throw Error('Invalid hostname');
        const pattern='https://'+host+'/*';
        if (!await chrome.permissions.request({origins:[pattern]})) {
          error='denied';
          return;
        }
        if (!await request('on')) throw Error('Registration');
        persistent=true;
      }
      const [current]=await chrome.tabs.query({active:true,currentWindow:true});
      if (current?.id!==tabId || new URL(current.url).origin!==siteOrigin) throw Error('Navigation');
      if (action==='off') {
        if (persistent) {
          if (!await request('off')) throw Error('Revocation');
          persistent=false;
        } else {
          await chrome.tabs.sendMessage(tabId,{type:'vprokDisconnect'}).catch(()=>{});
        }
        connected=false;
      } else {
        await attachPlayerDocuments(tabId,siteOrigin);
        connected=true;
      }
    } catch {
      error=action==='off'?'offFailed':'failed';
    } finally {
      busy=false;
      display(connected);
      await refresh();
    }
  }
  async function init() {
    connect.onclick=()=>act('once');
    byId('always').onclick=()=>act('on');
    byId('disconnect').onclick=()=>act('off');
    if (!privateTab) {
      try { persistent=await request('status'); } catch {}
    }
    connected=persistent || !!await chrome.tabs.sendMessage(tabId,{type:'vprokAttached'}).catch(()=>false);
    display(connected);
  }
  return {init,display};
})();
