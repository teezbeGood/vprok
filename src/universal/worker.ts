// No install-time host access. The registered bootstrap is the opt-in list.
chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
function canMonitor({url,origin,tab,frameId}:chrome.runtime.MessageSender) {
  try {
    const page = new URL(url);
    if (page.protocol!=='https:' || page.origin!==origin) return false;
    return !frameId || new URL(tab.url).origin===origin;
  } catch { return false; }
}
importScripts('scheduler.js');

function site(origin:string) {
  const url = new URL(origin);
  if (url.protocol!=='https:' || url.origin!==origin || url.hostname.includes('*')) throw Error('Invalid site');
  return {id:'site-'+url.hostname, pattern:'https://'+url.hostname+'/*'};
}
async function enabled(origin:string) {
  const {id,pattern} = site(origin);
  const [script] = await chrome.scripting.getRegisteredContentScripts({ids:[id]});
  return script?.matches?.[0]===pattern && chrome.permissions.contains({origins:[pattern]});
}
async function notify(message:Record<string,string|boolean>) {
  const tabs = await chrome.tabs.query({});
  await Promise.allSettled(tabs.filter(tab=>!tab.discarded && tab.id>=0)
    .map(tab=>chrome.tabs.sendMessage(tab.id,message)));
}
async function disconnect(id:string) {
  const [script] = await chrome.scripting.getRegisteredContentScripts({ids:[id]});
  if (script) await chrome.scripting.unregisterContentScripts({ids:[id]});
  await notify({type:'vprokDisconnect',hostname:id.slice(5)});
}
async function changeAccess({origin,action,tabId}:{origin:string;action:string;tabId:number}) {
  const {id,pattern} = site(origin);
  const tab = await chrome.tabs.get(tabId);
  if (tab.incognito || new URL(tab.url).origin!==origin) throw Error('Navigation');
  if (action==='status') return enabled(origin);
  if (action==='off') {
    await disconnect(id);
    return chrome.permissions.remove({origins:[pattern]});
  }
  if (action!=='on' || !await chrome.permissions.contains({origins:[pattern]})) return false;
  if (await enabled(origin)) return true;
  try {
    await chrome.scripting.registerContentScripts([{id,matches:[pattern],allFrames:true,
      persistAcrossSessions:true,runAt:'document_idle',js:['bootstrap.js']}]);
    return true;
  } catch (error) {
    if (await enabled(origin)) return true;
    await chrome.permissions.remove({origins:[pattern]});
    throw error;
  }
}
async function reconcile() {
  const scripts = await chrome.scripting.getRegisteredContentScripts();
  for (const {id,matches} of scripts) {
    if (id.startsWith('site-') && !await chrome.permissions.contains({origins:matches})) await disconnect(id);
  }
}
chrome.permissions.onRemoved.addListener(()=>reconcile().catch(()=>{}));
chrome.runtime.onInstalled.addListener(()=>reconcile().catch(()=>{}));

async function autoAttach(sender:chrome.runtime.MessageSender) {
  if (!canMonitor(sender) || sender.tab.incognito || !sender.documentId || !await enabled(sender.origin)) return;
  const target={tabId:sender.tab.id,documentIds:[sender.documentId]};
  await chrome.scripting.executeScript({target,world:'MAIN',files:['player.js']});
  await chrome.scripting.executeScript({target,files:['session.js','preferences.js','settings.js','monitor.js']});
  // A permission may be revoked between the bootstrap and the final injection.
  if (!await enabled(sender.origin)) {
    await chrome.tabs.sendMessage(sender.tab.id,{type:'vprokDisconnect'},{documentId:sender.documentId});
  }
}
async function prefs(sender:chrome.runtime.MessageSender,origin:string) {
  if (!canMonitor(sender) || origin!==sender.origin) return {};
  const {id,incognito} = sender.tab;
  const key = incognito ? 'private:'+id : 'site:'+origin;
  const data = await (incognito ? chrome.storage.session : chrome.storage.local).get(key);
  const row = data[key];
  if (!row || (incognito && row.origin!==origin)) return {};
  return {target:row.target,limitMiB:row.limitMiB};
}
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
  if (!m || sender.id!==chrome.runtime.id) return;
  if (m.type==='access' && sender.url===chrome.runtime.getURL('popup.html')) {
    changeAccess(m).then(reply,()=>reply(false));
  } else if (sender.tab && m.type==='vprokAuto') {
    autoAttach(sender).then(()=>reply(true),()=>reply(false));
  } else if (sender.tab && m.type==='vprokPrefs' && m.kind==='buffer') {
    prefs(sender,m.origin).then(reply,()=>reply({}));
  } else return;
  return true;
});
chrome.storage.onChanged.addListener((changes,area)=>{
  if (area==='local' && Object.keys(changes).some(key=>key.startsWith('site:')))
    notify({type:'vprokChanged',buffer:true}).catch(()=>{});
  if (area==='session') for (const key of Object.keys(changes)) {
    const id=/^private:(\d+)$/.exec(key)?.[1];
    if (id && changes[key].newValue)
      chrome.tabs.sendMessage(Number(id),{type:'vprokChanged',buffer:true}).catch(()=>{});
  }
});
chrome.tabs.onRemoved.addListener(id=>chrome.storage.session.remove(['private:'+id,'appearance:'+id]));
