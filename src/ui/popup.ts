const {t}=VprokUI;
const integration = globalThis.vprokIntegration;
const access = globalThis.vprokAccess;
const byId=(id:string)=>document.querySelector<HTMLElement>('#'+id);
const buttons=document.querySelectorAll<HTMLButtonElement>('nav button');
const cache=byId('cache'), limit=byId('limit') as HTMLSelectElement, hint=byId('hint');
const connect=byId('connect') as HTMLButtonElement, hold=byId('hold') as HTMLButtonElement;
let target:Mode, limitMiB:number, tabId:number, siteKey:string, siteOrigin:string, privateTab:boolean, player:BufferReport, revision=0;
let connected = false, error = '', missingPage = false;
const MiB=1048576;
const sizeLabel=(mib:number)=>mib>=1024 ? mib/1024+' '+t('gb') : mib+' '+t('mb');

function format(seconds:number) {
  const n=Math.floor(seconds);
  const pad=(value:number)=>String(value).padStart(2,'0');
  return (n>=3600 ? Math.floor(n/3600)+':'+pad(Math.floor(n/60)%60) : Math.floor(n/60))+':'+pad(n%60);
}

function notice(key?:string){
  byId('notice').hidden=!key;
  byId('notice').textContent=key?t(key):'';
}

// Estimate the remaining work from completed network transfers, not RAM reads.
// Once capacity runs out the next download depends on playback, so omit the ETA.
function forecast(data:BufferReport,capacity:number){
  const result={speed:'',eta:'',tip:''};
  if (!data || data.held || !['fetch','full'].includes(data.state)) return result;
  if (data.state==='fetch' && data.rate>0){
    const large=data.rate>=MiB;
    const number=new Intl.NumberFormat(VprokUI.language,{maximumFractionDigits:large?1:0});
    result.speed=number.format(Math.max(1,data.rate/(large?MiB:1024)))+' '+t(large?'mbps':'kbps');
  }
  if (!Number.isFinite(data.remaining)) return result;
  const density=data.density || (data.extra>=60 ? data.bytes/data.extra : 0);
  const seconds=Math.max(0,data.remaining-data.ahead-data.extra);
  const need=seconds*density;
  if (!need) return result;
  const expected=(data.bytes+need)/MiB;
  if (expected>capacity) {
    const next=VprokSettings.limits.find(n=>n>=expected);
    result.tip=next?t('suggest',sizeLabel(next)):t('tooBig');
  } else if(result.speed && data.density>0){
    const eta=Math.ceil(need/data.rate);
    if(eta>0 && eta<86400)result.eta=t('eta',format(eta));
  }
  return result;
}

function showUsage(data:BufferReport) {
  const bytes=Math.max(0,data.bytes||0);
  const space=byId('space') as HTMLProgressElement;
  const sharing=Number.isInteger(data.budget) && !data.held && !['end','limited'].includes(data.state);
  const cap=sharing?Math.min(limitMiB,data.budget):limitMiB;
  space.max=Math.max(1,cap);
  space.value=bytes/MiB;
  space.title=Math.floor(100*space.value/space.max)+' %';
  byId('used').textContent=cap ? Math.ceil(bytes/MiB)+' / '+cap+' '+t('mb') : t('noSpace');
  const {speed,eta,tip}=forecast(data,cap);
  byId('metrics').hidden=!speed;
  byId('speed').textContent=speed;
  byId('speed').title=t('rate');
  byId('eta').textContent=eta;
  byId('hits').hidden=!data.hits;
  byId('hits').textContent=t('hits',data.hits);
  const state=data.held && !hold.hidden?'held':data.state;
  const known=['held','offline','saveData','wait','fetch','full','end','retry','gap','limited'];
  byId('queue').textContent=t(known.includes(state)?state:'checking');
  if(cap<limitMiB && state==='full')return t('shared');
  if(state==='limited')return t(data.restriction||'limitedHint');
  const help:Record<string,string>={held:'heldHint',offline:'offlineHint',saveData:'dataHint',full:'fullHint',retry:'retryHint',gap:'gapHint'};
  return (tip && cap<limitMiB?t('shared'):tip) || (Object.hasOwn(help,state)?t(help[state]):'');
}

function showMeter(data:BufferReport,goal:number){
  byId('meter').hidden=!data;
  if(!data)return;
  const ahead=Math.max(0,data.ahead||0);
  const extra=cache.hidden?0:Math.max(0,data.extra||0);
  const total=ahead+extra;
  const max=Math.max(1,Math.min(goal===-1?data.remaining||total:goal||60,data.remaining??Infinity));
  byId('time').textContent=format(total);
  byId('inside').textContent=t('inside',format(ahead));
  byId('extra').hidden=cache.hidden;
  byId('extra').textContent=t('extra',format(extra));
  byId('detail').hidden=cache.hidden;
  byId('bufferBar').setAttribute('style','width:'+Math.min(100,100*ahead/max)+'%');
  byId('cacheBar').setAttribute('style','width:'+Math.min(100,100*extra/max)+'%');
}

async function refresh() {
  const current=++revision;
  const data=await chrome.tabs.sendMessage(tabId,{type:'readBuffer'}).catch(():null=>null);
  if(revision!==current)return;
  missingPage=!!(integration && siteOrigin && !data && !await integration.show(tabId));
  if(revision!==current)return;
  player=data;
  if(data)connected=true;
  const native=['MP4','WebM','M4V','Ogg'].includes(data?.engine);
  const unknown=data?.engine==='HTML5';
  const bufferOnly=data?.bufferOnly===true || ['dash.js','Shaka'].includes(data?.engine);
  connect.hidden=!access || !!data || !siteOrigin;
  access?.display(!!data || connected);
  connect.textContent=t(connected?'again':'connect');
  byId('options').hidden=!siteOrigin || !data || unknown;
  byId('engine').textContent=data?.engine||'';
  byId('modeTitle').textContent=native?t('native',data.engine):t('mode');
  const effective=native && target?-1:bufferOnly && target===-1?120:target;
  for(const button of buttons){
    const n=Number(button.value);
    button.hidden=(native && n>0)||(bufferOnly && n===-1);
    if(n===-1)button.textContent=t(native?'auto':'endMode');
    button.setAttribute('aria-pressed',String(n===effective));
  }
  cache.hidden=target!==-1 || native || bufferOnly || unknown || !(data?.actual>0);
  hold.hidden=cache.hidden || ['end','limited','saveData','offline'].includes(data?.state);
  hold.setAttribute('aria-pressed',String(!!data?.held));
  hold.textContent=t(data?.held?'restart':'pause');
  byId('state').textContent=t(!siteOrigin?'':missingPage?'missing':!data && !connected && access?'inactive':!data?'none':data.paused?'paused':'playing');
  showMeter(data,native||unknown?60:effective);
  const status=cache.hidden?'':showUsage(data);
  let text;
  if(error)text=t(error);
  else if(!siteOrigin)text=t(integration?'siteOnly':'https');
  else if(missingPage)text=t('reload');
  else if(!data)text=t(connect.hidden?'start':connected?'search':'permission');
  else if(unknown)text=t(['live','protected'].includes(data.reason)?data.reason:'unknown');
  else if(native)text=t(target?'nativeOn':'nativeOff');
  else if(!target)text=t(bufferOnly?'limitedHint':'defaultHint');
  else if(data.actual<0)text=t('cannot');
  else if(bufferOnly)text=t('buffer',format(data.actual));
  else if(target===-1)text=status;
  else if(data.actual<target)text=t('capped',format(data.actual));
  else if(data.ahead+0.3>=(data.remaining??Infinity))text=t('end');
  else text=t(data.ahead>=target?'ready':'filling');
  if(hint.textContent!==text)hint.textContent=text;
}

function render(settings:Partial<BufferSettings>) {
  ({ target, limitMiB } = VprokSettings.normalize(settings));
  cache.hidden = target !== -1;
  limit.value = String(limitMiB);
  document.querySelector<HTMLElement>('#ram').hidden = limitMiB <= 512;
  for (const button of buttons) button.setAttribute('aria-pressed',String(Number(button.value) === target));
  refresh();
}

async function save(change:Partial<BufferSettings>) {
  try {
    if (privateTab) {
      await chrome.storage.session.set({['private:'+tabId]:{origin:siteOrigin,target,limitMiB,...change}});
    } else await chrome.storage.local.set(siteKey ? { [siteKey]: { target, limitMiB, ...change } } : change);
    notice();
    render({ target, limitMiB, ...change });
  } catch {
    limit.value = String(limitMiB);
    notice('saveFailed');
  }
}

async function init() {
  await VprokUI.ready;
  const manifest = chrome.runtime.getManifest();
  document.querySelector<HTMLElement>('#version').textContent = manifest.version_name || manifest.version;
  const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
  tabId = tab.id;
  privateTab = !!tab.incognito;
  if (privateTab) document.querySelector<HTMLElement>('#privateNote').hidden=false;
  const site = document.querySelector<HTMLElement>('#site');
  let address = tab.url;
  if (integration && !address && await integration.show(tabId)) address=integration.origin;
  if (integration && !address?.startsWith(integration.origin+'/')) address=null;
  if (address?.startsWith('https://')) {
    const url = new URL(address);
    siteOrigin = url.origin;
    siteKey = integration ? null : 'site:'+siteOrigin;
    site.textContent = site.title = url.hostname;
    byId('domain').textContent=url.hostname;
    byId('sitePrefs').hidden=false;
  }
  if(access && siteOrigin) await access.init();
  hold.onclick = async () => {
    const held = hold.getAttribute('aria-pressed') !== 'true';
    if(!player?.instance) return;
    const to=player.documentId ? {documentId:player.documentId} : {};
    await chrome.tabs.sendMessage(tabId,{type:'holdBuffer',held,instance:player.instance},to).catch(():null => null);
    refresh();
  };
  function translate(){
    integration?.translate();
    byId('resetPrefs').textContent=t('reset');
    limit.length=0;
    for(const mib of VprokSettings.limits)limit.add(new Option(sizeLabel(mib),String(mib)));
    limit.value=String(limitMiB);
    const pool=byId('pool') as HTMLSelectElement, previous=pool.value;
    pool.length=0;
    for(const mib of VprokSettings.limits)pool.add(new Option(sizeLabel(mib),String(mib)));
    pool.value=previous||'1024';
    if(target!==undefined)refresh();
  }
  VprokUI.listen(translate);
  translate();
  if (privateTab) {
    const key='private:'+tabId;
    const prefs=(await chrome.storage.session.get(key))[key];
    render(prefs && prefs.origin===siteOrigin ? prefs : {});
  } else {
    const raw = await chrome.storage.local.get(siteKey || VprokSettings.defaults);
    render(siteKey ? raw[siteKey] || {} : raw);
  }
  for (const button of buttons) button.onclick = () => save({ target: Number(button.value) as Mode });
  limit.onchange = () => save({ limitMiB: Number(limit.value) });
  if (!privateTab) {
    if (siteOrigin && integration) integration.setup();
    const pool=byId('pool') as HTMLSelectElement;
    const {poolMiB}=await chrome.storage.local.get('poolMiB');
    let savedPool=String(VprokSettings.limits.includes(poolMiB)?poolMiB:1024);
    pool.value=savedPool;
    pool.onchange=async()=>{
      try {
        pool.disabled=true;
        await chrome.storage.local.set({poolMiB:Number(pool.value)});
        savedPool=pool.value;
        notice();
      } catch { pool.value=savedPool;notice('saveFailed'); }
      finally { pool.disabled=false; }
    };
    byId('poolPrefs').hidden=false;
    const reset=document.querySelector<HTMLButtonElement>('#resetPrefs');
    reset.hidden=false;
    let confirmation:number;
    VprokUI.listen(()=>{clearTimeout(confirmation);confirmation=null});
    reset.onclick=async()=>{
      if(!confirmation){
        reset.textContent=t('confirmReset');
        confirmation=setTimeout(()=>{reset.textContent=t('reset');confirmation=null;},4500);
        return;
      }
      clearTimeout(confirmation);
      reset.disabled=true;
      try {
        const keys=Object.keys(await chrome.storage.local.get()).filter(k=>
          ['limitMiB','target'].includes(k) || k.startsWith('site:') || integration?.resetKey(k));
        if(keys.length) await chrome.storage.local.remove(keys);
        location.reload();
      } catch {
        confirmation=null;
        reset.disabled=false;
        reset.textContent=t('reset');
        notice('resetFailed');
      }
    };
  }
  setInterval(refresh, 1000);
}
init();
