// A popup opened by the user can examine the top page with activeTab. Return
// only possible player origins, never embed paths, query strings or media URLs.
function discoverPlayers(expected:string) {
  if (location.origin!==expected || globalThis.origin!==expected || window!==top) return null;
  const frames=new Map<string,number>();
  for (const element of document.querySelectorAll<HTMLIFrameElement>('iframe[src]')) {
    const rect=element.getBoundingClientRect();
    if (rect.width<200 || rect.height<112 || rect.right<=0 || rect.left>=innerWidth ||
        element.hasAttribute('srcdoc') || element.hasAttribute('hidden') ||
        (element.hasAttribute('sandbox') && !element.sandbox.contains('allow-same-origin'))) continue;
    const style=getComputedStyle(element);
    if (style.visibility!=='visible' || style.opacity==='0') continue;
    try {
      const url=new URL(element.src);
      if (url.protocol!=='https:' || url.origin===expected || url.hostname.includes('*') ||
          url.username || url.password) continue;
      const video=element.allowFullscreen || /fullscreen|autoplay|picture-in-picture/i.test(element.allow) ||
        /video|player|embed|stream|плеер/i.test(element.title+' '+url.hostname+' '+url.pathname);
      const ratio=rect.width/rect.height;
      if (!video && (ratio<1.3 || ratio>2.4 || rect.width<320)) continue;
      const visible=rect.bottom>0 && rect.top<innerHeight;
      const score=Number(video)*2e8+Number(visible)*1e8+Math.min(1e8,rect.width*rect.height);
      frames.set(url.origin,Math.max(frames.get(url.origin)||0,score));
    } catch {}
  }
  const direct=[...document.querySelectorAll('video,media-player,hls-video,video-js,mux-player')]
    .some(v=>v.clientWidth>=200 && v.clientHeight>=112);
  return {direct,frames:[...frames].sort((a,b)=>b[1]-a[1]).slice(0,8).map(([origin])=>origin)};
}

// Pinned by documentId after this probe. Only the selected direct embed is
// eligible across origins, even if Chrome has granted other host permissions.
function eligibleDocument(expected:string,frame?:string) {
  if (globalThis.origin!==location.origin) return false;
  if (window === top) return location.origin===expected;
  if (!window.innerWidth || !window.innerHeight) return false;
  const parents=Array.from(location.ancestorOrigins);
  if (location.origin!==expected)
    return location.origin===frame && parents.length===1 && parents[0]===expected ? 'embed' : false;
  if (!parents.every(parent=>parent===expected)) return false;
  return !!document.querySelector('video,media-player,media-provider,media-controller,hls-video,mux-player,mux-video,video-js');
}

async function attachPlayerDocuments(tabId:number, expected:string, frame?:string) {
  const probe = (target:chrome.scripting.InjectionTarget)=>chrome.scripting.executeScript({
    target,func:eligibleDocument,args:frame?[expected,frame]:[expected]});
  const results = await probe({tabId,allFrames:true}).catch(()=>probe({tabId}));
  const eligible = results.filter(d=>(d.result===true || (frame && d.result==='embed')) && d.documentId);
  if (!eligible.some(d=>d.frameId===0)) throw Error('Navigation');
  const attached=await Promise.allSettled(eligible.map(async d=>{
    const target={tabId,documentIds:[d.documentId]};
    await chrome.scripting.executeScript({target,world:'MAIN',files:['player.js']});
    await chrome.scripting.executeScript({
      target,files:['session.js','preferences.js','settings.js','monitor.js']
    });
    return d.result;
  }));
  if (!attached.some(r=>r.status==='fulfilled')) throw Error('No document');
  return !frame || attached.some(r=>r.status==='fulfilled' && r.value==='embed');
}

globalThis.vprokAccess = (() => {
  let persistent=false, busy=false, direct=false, scanned=false;
  let frames:string[]=[], saved:string[]=[], selected='', lastScan=0;
  const choose=()=>byId('playerChoice') as HTMLSelectElement;
  function request(action:string,frame?:string) {
    return chrome.runtime.sendMessage({type:'access',action,origin:siteOrigin,tabId,frame});
  }
  async function scan() {
    if (privateTab || !siteOrigin || !chrome.scripting) return;
    lastScan=Date.now();
    try {
      const [row]=await chrome.scripting.executeScript({
        target:{tabId,frameIds:[0]},func:discoverPlayers,args:[siteOrigin]});
      if (!row?.result || !Array.isArray(row.result.frames)) return;
      const {direct:hasMedia,frames:found}=row.result;
      if (scanned && direct===hasMedia && frames.join()===found.join()) return;
      frames=found;
      direct=hasMedia;
      if (!scanned || !frames.includes(selected) && !(direct && !selected))
        selected=direct?'':frames.find(f=>saved.includes(f)) || frames[0] || '';
      scanned=true;
      options();
    } catch { /* Restricted pages can still display their connection state. */ }
  }
  function options() {
    const select=choose();
    select.length=0;
    if (direct) select.add(new Option(t('pagePlayer'),''));
    for (const frame of frames) select.add(new Option(new URL(frame).host,frame));
    select.value=selected;
  }
  function links(){
    const box=byId('linked');
    box.hidden=!saved.length;
    box.textContent='';
    for(const frame of saved){
      const button=document.createElement('button');
      button.textContent=t('unlink',new URL(frame).host);
      button.onclick=()=>act('forget',frame);
      box.append(button);
    }
  }
  function display(active:boolean) {
    const always=byId('always') as HTMLButtonElement, off=byId('disconnect') as HTMLButtonElement;
    always.hidden=!siteOrigin || !!privateTab || persistent || !!selected && !player;
    off.hidden=!siteOrigin || (!active && !persistent);
    off.textContent=t(persistent?'off':'detach');
    const needs=!!selected && !saved.includes(selected);
    const multiple=frames.length+Number(direct)>1;
    choose().hidden=!!player || !multiple;
    connect.textContent=t(busy?'connecting':needs?'embedConnect':active?'again':'connect');
    connect.title=needs?t('rememberPlayer',new URL(selected).host):'';
    const domain=byId('playerHost');
    domain.hidden=!!player || !selected || multiple;
    domain.textContent=selected?new URL(selected).host:'';
    for (const button of [connect,always,off,choose()]) button.disabled=busy;
    if (!player && siteOrigin) {
      byId('state').textContent=t(needs?'needsAccess':active?'startShort':'inactive');
      if (!busy && !privateTab && chrome.scripting && Date.now()-lastScan>2500)
        scan().then(()=>{if (!player && !busy) display(connected)});
    }
  }
  async function act(action:'once'|'on'|'off'|'forget',frame?:string) {
    if (busy) return;
    busy=true;
    error='';
    display(connected);
    try {
      const remember=action==='on' || action==='once' && !!frame && !saved.includes(frame);
      if (remember) {
        // Keep permissions.request in the click gesture. Chrome host patterns
        // cover all ports, while the stored embed pair includes both ports.
        const origins=[...new Set([siteOrigin,...(frame?[frame]:[])].map(origin=>{
          const url=new URL(origin);
          if (url.protocol!=='https:' || url.origin!==origin || url.hostname.includes('*')) throw Error();
          return 'https://'+url.hostname+'/*';
        }))];
        if (privateTab || !await chrome.permissions.request({origins})) { error='denied'; return; }
      }
      const [current]=await chrome.tabs.query({active:true,currentWindow:true});
      if (current?.id!==tabId || new URL(current.url).origin!==siteOrigin) throw Error('Navigation');
      if (action==='off' || action==='forget') {
        if (persistent) {
          if (!await request(action,frame)) throw Error('Revocation');
          if(action==='off') persistent=false;
          saved=action==='off'?[]:saved.filter(f=>f!==frame);
          links();
        } else await chrome.tabs.sendMessage(tabId,{type:'vprokDisconnect'}).catch(()=>{});
        connected=persistent;
      } else {
        if (remember) {
          if (!await request('on',frame)) throw Error('Registration');
          persistent=true;
          if(frame && !saved.includes(frame)) saved.push(frame);
          links();
        }
        if(!await attachPlayerDocuments(tabId,siteOrigin,frame)) error='reloadPlayer';
        connected=true;
      }
    } catch {
      error=action==='off'||action==='forget'?'offFailed':'failed';
    } finally {
      busy=false;
      await refresh();
      display(connected);
    }
  }
  async function init() {
    connect.onclick=()=>act('once',selected||undefined);
    byId('always').onclick=()=>act('on');
    byId('disconnect').onclick=()=>act('off');
    choose().onchange=()=>{selected=choose().value;error='';refresh()};
    if (!privateTab) {
      try {
        persistent=await request('status');
        if(persistent) {
          const list=await request('frames');
          if(Array.isArray(list)) saved=list;
        }
      } catch {}
    }
    connected=persistent || !!await chrome.tabs.sendMessage(tabId,{type:'vprokAttached'}).catch(()=>false);
    await scan();
    links();
    VprokUI.listen(()=>{options();links()});
    display(connected);
  }
  return {init,display};
})();
