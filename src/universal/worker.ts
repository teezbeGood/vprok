// No install-time host access. Restore existing opt-ins only with retained Chrome permissions.
chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
function site(origin:string) {
  const url = new URL(origin);
  if (url.protocol!=='https:' || url.origin!==origin || url.hostname.includes('*')) throw Error('Invalid site');
  return {id:'site-'+url.hostname, pattern:'https://'+url.hostname+'/*'};
}
function pairId(parent:string,frame:string) {
  return 'pair-'+encodeURIComponent(parent)+'@'+encodeURIComponent(frame);
}
function pair(id:string) {
  if (!id.startsWith('pair-')) return;
  const [parent,frame]=id.slice(5).split('@').map(decodeURIComponent);
  return {parent,frame,owner:site(parent).id};
}
async function enabled(origin:string,frame?:string) {
  const {id,pattern}=site(origin);
  const ids=[id], origins=[pattern];
  if (frame) {
    ids.push(pairId(origin,frame));
    origins.push(site(frame).pattern);
  }
  const scripts=await chrome.scripting.getRegisteredContentScripts({ids});
  return ids.every((id,i)=>scripts.some(s=>s.id===id && s.matches?.[0]===origins[i])) &&
    chrome.permissions.contains({origins});
}
function parentOf(sender:chrome.runtime.MessageSender) {
  const page=new URL(sender.url);
  if (page.protocol!=='https:' || page.origin!==sender.origin) throw Error('Invalid sender');
  return sender.frameId ? new URL(sender.tab.url).origin : page.origin;
}
function canMonitor(sender:chrome.runtime.MessageSender):boolean|Promise<boolean> {
  try {
    const parent=parentOf(sender);
    return parent===sender.origin || (!sender.tab.incognito && !!sender.documentId && enabled(parent,sender.origin));
  } catch { return false; }
}
importScripts('disk.js');
importScripts('scheduler.js');
importScripts('update.js');

async function notify(message:Record<string,string|boolean>) {
  const tabs = await chrome.tabs.query({});
  await Promise.allSettled(tabs.filter(tab=>!tab.discarded && tab.id>=0)
    .map(tab=>chrome.tabs.sendMessage(tab.id,message)));
}
type Rule=chrome.scripting.RegisteredContentScript;
async function release(patterns:string[]) {
  const rules=await chrome.scripting.getRegisteredContentScripts();
  for(const pattern of new Set(patterns)) {
    if (!rules.some(r=>r.matches?.includes(pattern)) && await chrome.permissions.contains({origins:[pattern]}))
      await chrome.permissions.remove({origins:[pattern]});
  }
}
async function disconnect(rules:Rule[]) {
  if (!rules.length) return;
  await chrome.scripting.unregisterContentScripts({ids:rules.map(r=>r.id)});
  for(const {id} of rules) {
    const embed=pair(id);
    if(embed && rules.some(r=>r.id===embed.owner)) continue;
    await notify(embed ? {type:'vprokDisconnect',parent:embed.parent,frame:embed.frame} :
      {type:'vprokDisconnect',hostname:id.slice(5)});
  }
  await release(rules.flatMap(r=>r.matches));
}
async function changeAccess({origin,action,tabId,frame}:{origin:string;action:string;tabId:number;frame?:string}) {
  const {id,pattern}=site(origin);
  const tab = await chrome.tabs.get(tabId).catch(():null=>null);
  if (!tab || tab.incognito || !tab.url || new URL(tab.url).origin!==origin) {
    if (action==='on') await release(frame?[pattern,site(frame).pattern]:[pattern]);
    throw Error('Navigation');
  }
  if (action==='status') return enabled(origin);
  const rules=await chrome.scripting.getRegisteredContentScripts();
  if (action==='off') {
    await disconnect(rules.filter(r=>r.id===id || pair(r.id)?.owner===id));
    return true;
  }
  if (action==='frames') return rules.map(r=>pair(r.id)).filter(p=>p?.parent===origin).map(p=>p.frame);
  if (action==='forget' && frame) {
    await disconnect(rules.filter(r=>r.id===pairId(origin,frame)));
    return true;
  }
  if (action!=='on' || frame===origin) return false;
  const requested=[{id,matches:[pattern],js:['bootstrap.js']}];
  if(frame) requested.push({id:pairId(origin,frame),matches:[site(frame).pattern],js:['embed.js']});
  const origins=requested.flatMap(r=>r.matches);
  if (!await chrome.permissions.contains({origins})) return false;
  const add=requested.filter(r=>!rules.some(old=>old.id===r.id));
  try {
    if(add.length) await chrome.scripting.registerContentScripts(add.map(r=>({...r,
      allFrames:true,persistAcrossSessions:true,runAt:'document_idle'})));
    return await enabled(origin,frame);
  } catch (error) {
    if (await enabled(origin,frame)) return true;
    await release(origins);
    throw error;
  }
}
async function reconcile() {
  const rules=await chrome.scripting.getRegisteredContentScripts();
  const invalid:Rule[]=[];
  for (const rule of rules) {
    const embed=pair(rule.id);
    if (embed ? !await enabled(embed.parent,embed.frame) :
        rule.id.startsWith('site-') && !await chrome.permissions.contains({origins:rule.matches})) invalid.push(rule);
  }
  await disconnect(invalid);
}
// Serialize registration, removal and permission callbacks for shared hosts.
let changes=Promise.resolve<unknown>(null);
function serial<T>(action:()=>Promise<T>) {
  const next=changes.then(action);
  changes=next.catch(()=>{});
  return next;
}
// Chrome can clear dynamic registrations during extension reload. Persist only
// the canonical identifiers, never script names, tab IDs or page URLs.
async function rememberAccess() {
  const rules=await chrome.scripting.getRegisteredContentScripts();
  const savedAccess=rules.map(r=>r.id).filter(id=>id.startsWith('site-') || id.startsWith('pair-'));
  await chrome.storage.local.set({savedAccess});
}
function restoreRule(id:string):Rule {
  if(typeof id!=='string') return;
  const embed=pair(id);
  const host=embed ? embed.frame : 'https://'+id.slice(5);
  if (embed ? pairId(embed.parent,embed.frame)!==id : site(host).id!==id) return;
  return {id,matches:[site(host).pattern],js:[embed?'embed.js':'bootstrap.js'],
    runAt:'document_idle',persistAcrossSessions:true,allFrames:true};
}
async function restoreAccess(){
  const {savedAccess}=await chrome.storage.local.get('savedAccess');
  const existing=await chrome.scripting.getRegisteredContentScripts();
  const known=new Set(existing.map(r=>r.id));
  if(Array.isArray(savedAccess)){
    // A pair requires both its parent rule and its own host permission.
    const ids=savedAccess.filter(id=>typeof id==='string');
    for(const id of [...ids.filter(id=>id.startsWith('site-')),...ids.filter(id=>id.startsWith('pair-'))]){
      try {
        if(known.has(id)) continue;
        const rule=restoreRule(id),embed=pair(id);
        if(!rule || (embed && !known.has(embed.owner)) ||
           !await chrome.permissions.contains({origins:rule.matches})) continue;
        await chrome.scripting.registerContentScripts([rule]);
        known.add(id);
      } catch { /* Invalid or withdrawn entries cannot grant access. */ }
    }
  }
  await reconcile();
  await rememberAccess();
}

async function reconnectOpenTabs(){
  const rules=await chrome.scripting.getRegisteredContentScripts();
  const sites=rules.filter(r=>r.id.startsWith('site-'));
  if(!sites.length) return;
  const tabs=await chrome.tabs.query({url:sites.flatMap(r=>r.matches)});
  await Promise.allSettled(tabs.map(async tab=>{
    if(tab.incognito || tab.discarded || tab.id<0 || !tab.url?.startsWith('https://')) return;
    const origin=new URL(tab.url).origin;
    if (!await enabled(origin)) return;
    const frames=rules.map(r=>pair(r.id)).filter(p=>p?.parent===origin).map(p=>p.frame);
    const probe=(target:chrome.scripting.InjectionTarget)=>chrome.scripting.executeScript({
      target,args:[origin,frames] as [string,string[]],
      func:(parent:string,allowed:string[])=>{
        if(globalThis.origin!==location.origin || globalThis.vprokSession?.current()) return null;
        const ancestors=Array.from(location.ancestorOrigins);
        if(location.origin===parent && ancestors.every(a=>a===parent)) return 'bootstrap.js';
        if(ancestors.length===1 && ancestors[0]===parent && allowed.includes(location.origin)) return 'embed.js';
        return null;
      }
    });
    const docs=await probe({tabId:tab.id,allFrames:true}).catch(()=>probe({tabId:tab.id}));
    // Reuse the normal permission and exact-origin checks on the pinned document.
    await Promise.allSettled(docs.map(async d=>{
      if(!d.documentId || (d.result!=='bootstrap.js' && d.result!=='embed.js')) return;
      await chrome.scripting.executeScript({
        target:{tabId:tab.id,documentIds:[d.documentId]},args:[d.result==='embed.js'] as [boolean],
        func:async (embedded:boolean)=>{
          if (embedded && (!innerWidth || !innerHeight)) return;
          const message=embedded ? {type:'vprokEmbed',parent:location.ancestorOrigins[0]} : {type:'vprokAuto'};
          const ok=await chrome.runtime.sendMessage(message).catch(()=>false);
          const version=chrome.runtime.getManifest().version;
          const ready=ok && globalThis.vprokSession?.current() && globalThis.vprokSession.version===version &&
            globalThis.vprokMonitor;
          console.info('[Впрок '+version+'] '+(embedded?'Плеер':'Страница')+
            (ready?' · связь восстановлена':' · нет подключения'));
        }
      });
    }));
  }));
}
chrome.permissions.onRemoved.addListener(()=>serial(async()=>{await reconcile();await rememberAccess()}));
chrome.runtime.onInstalled.addListener(({reason})=>serial(async()=>{
  if(reason!=='update') return reconcile();
  await restoreAccess();
  await reconnectOpenTabs();
}));

async function autoAttach(sender:chrome.runtime.MessageSender,embed:boolean,parent?:string) {
  if (sender.tab.incognito || !sender.documentId) return;
  const origin=parentOf(sender);
  if (embed ? !sender.frameId || parent!==origin || origin===sender.origin : origin!==sender.origin) return;
  const frame=embed?sender.origin:undefined;
  if (!await enabled(origin,frame)) return;
  const target={tabId:sender.tab.id,documentIds:[sender.documentId]};
  await chrome.scripting.executeScript({target,world:'MAIN',files:['player.js']});
  await chrome.scripting.executeScript({target,files:['session.js','preferences.js','settings.js','monitor.js']});
  if (!await enabled(origin,frame)) {
    await chrome.tabs.sendMessage(sender.tab.id,{type:'vprokDisconnect'},{documentId:sender.documentId});
    return false;
  }
  return true;
}
async function prefs(sender:chrome.runtime.MessageSender,origin:string) {
  if (!await canMonitor(sender) || origin!==parentOf(sender)) return {};
  const {id,incognito} = sender.tab;
  const key = incognito ? 'private:'+id : 'site:'+origin;
  const data = await (incognito ? chrome.storage.session : chrome.storage.local).get([key,'cacheStorage']);
  const row = data[key];
  if (!row || (incognito && row.origin!==origin)) return {};
  return {target:row.target,limitMiB:row.limitMiB,hybrid:!incognito && data.cacheStorage!=='ram'};
}
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
  if (!m || sender.id!==chrome.runtime.id) return;
  if (m.type==='access' && sender.url===chrome.runtime.getURL('popup.html')) {
    serial(async()=>{
      const result=await changeAccess(m);
      if(result===true && ['on','off','forget'].includes(m.action)) await rememberAccess();
      return result;
    }).then(reply,()=>reply(false));
  } else if (sender.tab && (m.type==='vprokAuto'||m.type==='vprokEmbed')) {
    autoAttach(sender,m.type==='vprokEmbed',m.parent).then(ok=>reply(ok===true),()=>reply(false));
  } else if (sender.tab && m.type==='vprokPrefs' && m.kind==='buffer') {
    prefs(sender,m.origin).then(reply,()=>reply({}));
  } else return;
  return true;
});
chrome.storage.onChanged.addListener((changes,area)=>{
  if (area==='local' && (changes.cacheStorage || Object.keys(changes).some(key=>key.startsWith('site:'))))
    notify({type:'vprokChanged',buffer:true}).catch(()=>{});
  if (area==='session') for (const key of Object.keys(changes)) {
    const id=/^private:(\d+)$/.exec(key)?.[1];
    if (id && changes[key].newValue)
      chrome.tabs.sendMessage(Number(id),{type:'vprokChanged',buffer:true}).catch(()=>{});
  }
});
chrome.tabs.onRemoved.addListener(id=>chrome.storage.session.remove(['private:'+id,'appearance:'+id]));
