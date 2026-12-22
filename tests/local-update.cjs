// Exercise the packaged updater, including the real per-file SHA-256 checks.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {createHash}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
module.exports=function updateSuite(folder){
  const read=name=>fs.readFileSync(path.join(folder,name));
  const code=read('update.js').toString();
  const manifest=JSON.parse(read('manifest.json'));
  const build=JSON.parse(read('build.json'));
  const key='vprok-local-build';
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  async function setup({store={},same=false,installType='development',current={},existing}={}){
    const changes={}, events={},files=new Map();
    const state={reloads:0,requests:[],alarms:[],store,events,files,tabs:[],busy:false,existing};
    const event=k=>({addListener:f=>events[k]=f});
    const chrome={
      runtime:{getManifest:()=>({...manifest,...current}),getURL:p=>'chrome-extension://local/'+p,
        reload:()=>state.reloads++,onStartup:event('startup'),onInstalled:event('install'),
        getContexts:async()=>state.popup?[{}]:[]},
      management:{getSelf:async()=>({installType})},
      alarms:{get:async name=>state.existing,create:async(name,info)=>{
        state.alarms.push({name,...info});state.existing=info;
      },onAlarm:event('alarm')},
      tabs:{query:async()=>state.tabs,sendMessage:async(id,msg)=>{state.message=msg;return state.busy}},
      scripting:{getRegisteredContentScripts:async()=>[]},
      storage:{local:{get:async()=>store,set:async patch=>Object.assign(store,patch)}}
    };
    const fetch=async(url,options)=>{
      const name=url.slice('chrome-extension://local/'.length);
      state.requests.push({url,options});
      if(!url.startsWith('chrome-extension://local/') || !/^[\w./-]+$/.test(name) || name.includes('..')) throw Error();
      if(state.fail===name) return new Response('',{status:404});
      if(name==='build.json') return new Response(JSON.stringify({...build,...changes}));
      return new Response(files.get(name)||read(name));
    };
    state.changes=changes;
    state.poll=()=>events.alarm?.({name:key});
    vm.runInNewContext(same?code:code.replace(build.id,'f'.repeat(64)),{chrome,fetch,crypto,URL,console:{warn(){}}});
    await tick();
    return state;
  }
  test('the local timer is installed independently of tabs and wakes up without resetting the deadline',async()=>{
    const s=await setup({same:true});
    assert.deepEqual(s.alarms,[{name:key,periodInMinutes:5}]);
    await s.events.alarm({name:'other'});
    assert.equal(s.requests.length,0);
    await s.events.startup();await s.poll();
    assert.equal(s.reloads,0);assert.equal(s.requests.length,2);
    assert(s.requests.every(r=>r.url==='chrome-extension://local/build.json' && r.options.cache==='no-store'));
    const restart=await setup({same:true,existing:{periodInMinutes:5}});
    assert.equal(restart.alarms.length,0);
    assert.equal(restart.requests.length,0);
  });
  test('identical rebuilds stay idle, changed same-version packages and new releases apply once',async()=>{
    const store={};
    const s=await setup({store});
    await Promise.all([s.poll(),s.poll(),s.events.startup()]);
    assert.equal(s.reloads,1);
    assert(s.requests.every(r=>r.url.startsWith('chrome-extension://local/') && r.options.redirect==='error'));
    assert.equal(s.requests.filter(r=>r.url.endsWith('build.json')).length,2);
    assert.deepEqual(Object.keys(store),['lastLocalReload']);
    const again=await setup({store});
    await again.poll();assert.equal(again.reloads,0);
    const older=await setup({current:{version:'1.10.0'}});
    await older.events.startup();assert.equal(older.reloads,1);
  });
  test('use the installed fingerprint even if a suspended worker starts from the new files',async()=>{
    const store={installedBuild:'a'.repeat(64)};
    const s=await setup({same:true,store});
    await s.poll();assert.equal(s.reloads,1);
    const live=await setup({same:true,store});
    await live.events.install({reason:'update'});
    assert.equal(store.installedBuild,build.id);
    await live.poll();assert.equal(live.reloads,0);
  });
  test('postpone a busy tab or open popup, return to the normal schedule when idle',async()=>{
    const s=await setup();
    s.tabs=[{id:4,url:'https://watch.example/video?secret=abc'}];
    s.busy=true;
    await s.poll();assert.equal(s.reloads,0);assert.equal(s.existing.periodInMinutes,1);
    assert.equal(s.message.type,'vprokBusy');assert.equal(s.message.temporary,!manifest.host_permissions?.length);
    s.busy=false;s.popup=true;await s.poll();assert.equal(s.reloads,0);
    assert.deepEqual(s.store,{});
    s.popup=false;await s.poll();assert.equal(s.reloads,1);
    await s.poll();assert.equal(s.existing.periodInMinutes,5);
  });
  test('store and non-development installations never schedule local updates',async()=>{
    for(const options of [{installType:'normal'},{installType:'admin'},{current:{update_url:'https://example.test/'}}]){
      const s=await setup(options);await s.events.startup?.();await s.poll();
      assert.equal(s.alarms.length,0);assert.equal(s.requests.length,0);assert.equal(s.reloads,0);
    }
  });
  test('skip downgrades, malformed IDs, foreign editions, path escapes and unexpected permission changes',async()=>{
    for(const patch of [{version:'0.1.0'},{version:'2.3-beta'},{version:'2.3.70000'},{version:42},
      {edition:'other'},{id:'abc'},{files:{...build.files,'../other.js':'0'.repeat(64)}}]){
      const s=await setup();Object.assign(s.changes,patch);await s.poll();assert.equal(s.reloads,0);
      assert.equal(s.requests.length,1);
    }
    for(const patch of [{name:'Another'},{manifest_version:2},{permissions:['tabs']},{host_permissions:['<all_urls>']},
      {update_url:'https://example.test/update'},{version:'9.0.0'}]){
      const s=await setup();
      const bytes=Buffer.from(JSON.stringify({...manifest,...patch}));
      s.files.set('manifest.json',bytes);
      s.changes.files={...build.files,'manifest.json':createHash('sha256').update(bytes).digest('hex')};
      await s.poll();assert.equal(s.reloads,0);
    }
  });
  test('a partial or corrupt package recovers without manual reset',async()=>{
    const s=await setup();
    s.fail='worker.js';await s.poll();assert.equal(s.reloads,0);
    s.fail=null;s.files.set('player.js','incomplete');await s.poll();
    assert.equal(s.reloads,0);assert.deepEqual(s.store,{});
    s.files.clear();await s.poll();assert.equal(s.reloads,1);
  });
  test('the completion marker covers every shipped file, with the right worker and timer permission',()=>{
    assert(manifest.permissions.includes('alarms'));
    assert(read(manifest.background.service_worker).toString().includes('update.js'));
    assert.equal(manifest.version,build.version);
    assert(code.includes(build.id));
    for(const [name,hash] of Object.entries(build.files))
      assert.equal(createHash('sha256').update(read(name)).digest('hex'),hash,name);
  });
};
