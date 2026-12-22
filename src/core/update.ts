// Imported by both MV3 workers. A site, tab or popup cannot request a reload.
(() => {
  if (!chrome.alarms?.onAlarm || !chrome.management?.getSelf) return;
  const runtime=chrome.runtime;
  const current=runtime.getManifest();
  if (current.update_url) return;
  const alarm='vprok-local-build';
  const active='__VPROK_BUILD__';
  const edition='__VPROK_EDITION__';
  const name='__VPROK_NAME__';
  const normal=5, pending=1;
  let checking:Promise<void>;
  const development=chrome.management.getSelf().then(info=>info.installType==='development',()=>false);

  async function schedule(period:number,ensureOnly=false) {
    if (!await development) return;
    const previous=await chrome.alarms.get(alarm);
    if (!previous || (!ensureOnly && previous.periodInMinutes!==period))
      await chrome.alarms.create(alarm,{periodInMinutes:period});
  }

  function eligibleVersion(candidate:string) {
    if (typeof candidate!=='string' || !/^\d{1,5}(\.\d{1,5}){2}$/.test(candidate)) return false;
    const numbers=candidate.split('.').map(Number);
    if (numbers.some(n=>n>65535) || numbers.join('.')!==candidate) return false;
    const installed=current.version.split('.').map(Number);
    for(let i=0;i<3;i++) if(numbers[i]!==installed[i]) return numbers[i]>installed[i];
    return candidate===current.version;
  }

  async function read(path:string) {
    const response=await fetch(runtime.getURL(path),{cache:'no-store',redirect:'error'});
    if(!response.ok) throw Error('Incomplete build');
    return response;
  }

  async function matches(path:string,digest:string) {
    const bytes=await (await read(path)).arrayBuffer();
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    return Array.from(hash,n=>n.toString(16).padStart(2,'0')).join('')===digest;
  }

  function compatible(manifest:chrome.runtime.Manifest) {
    if (manifest.name!==name || manifest.manifest_version!==3 || manifest.update_url ||
        manifest.background?.service_worker!=='worker.js') return false;
    // Permission changes require a manual review in Chrome.
    for (const key of ['permissions','optional_permissions','host_permissions','optional_host_permissions'] as const) {
      if (JSON.stringify(manifest[key]||[])!==JSON.stringify(current[key]||[])) return false;
    }
    return true;
  }

  async function busy() {
    if (runtime.getContexts && (await runtime.getContexts({contextTypes:['POPUP' as chrome.runtime.ContextType]})).length)
      return true;
    // Only ask for a yes/no answer when a new build actually exists.
    const tabs=await chrome.tabs.query({});
    const sites=new Set((await chrome.scripting.getRegisteredContentScripts()).map(s=>s.id));
    const fixed=!!current.host_permissions?.length;
    const responses=await Promise.all(tabs.filter(t=>!t.discarded && t.id>=0).map(t=>{
      const temporary=t.incognito || (!fixed && (!t.url?.startsWith('https://') || !sites.has('site-'+new URL(t.url).hostname)));
      return chrome.tabs.sendMessage(t.id,{type:'vprokBusy',temporary}).catch(()=>false);
    }));
    return responses.some(value=>value===true);
  }

  async function inspect() {
    if (!await development) return;
    const raw=await (await read('build.json')).text();
    const build=JSON.parse(raw);
    if (build.edition!==edition || !eligibleVersion(build.version) || typeof build.id!=='string' ||
        !/^[a-f0-9]{64}$/.test(build.id)) return schedule(normal);
    // Some hosts restart a suspended worker from the new files before reloading
    // the extension. Track activation separately from worker wake-ups.
    const {lastLocalReload,installedBuild}=await chrome.storage.local.get(['lastLocalReload','installedBuild']);
    const loaded=installedBuild || active;
    if (build.id===loaded && build.version===current.version) return schedule(normal);
    const attempt=loaded+'>'+build.id;
    if (lastLocalReload===attempt) return schedule(normal);
    const files=Object.entries<string>(build.files);
    if (files.length>128 || !['worker.js','update.js','manifest.json','popup.html','monitor.js','player.js']
        .every(key=>Object.hasOwn(build.files,key)) ||
        !files.every(([path,hex])=>/^(?:_locales\/(?:ru|en)\/messages\.json|[a-zA-Z0-9_-]+\.(?:js|json|css|png|txt|html))$/.test(path)
          && typeof hex==='string' && /^[a-f0-9]{64}$/.test(hex))) return;
    const disk=await (await read('manifest.json')).json();
    if (disk.version!==build.version || !compatible(disk)) return schedule(normal);
    if (await busy()) return schedule(pending);
    // An interrupted build or ZIP extraction must not restart the extension.
    const valid=await Promise.all(files.map(([path,hex])=>matches(path,hex)));
    if (valid.includes(false) || (await (await read('build.json')).text())!==raw) return schedule(pending);
    await chrome.storage.local.set({lastLocalReload:attempt});
    runtime.reload();
  }

  function check() {
    checking??=inspect().catch(()=>console.warn('[Впрок] Локальная сборка пока недоступна'))
      .finally(()=>{checking=undefined});
    return checking;
  }
  chrome.alarms.onAlarm.addListener(info=>{if (info.name===alarm) return check()});
  runtime.onStartup.addListener(check);
  runtime.onInstalled.addListener(async ({reason})=>{
    if (!await development) return;
    if(reason==='install' || reason==='update')
      await chrome.storage.local.set({installedBuild:active,lastLocalReload:null});
    await schedule(normal);
  });
  // The browser may clear alarms. Repair a missing schedule without pushing
  // the next deadline forward each time the worker resumes.
  void schedule(normal,true).catch(()=>{});
})();
