const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function event(){
  const listeners=[];
  return {addListener:f=>listeners.push(f),emit(...args){return listeners.map(f=>f(...args))}};
}
const origin='https://media.example:8443', pattern='https://media.example/*';
const popup='chrome-extension://id/popup.html';
const tab={id:8,url:origin+'/watch?q=secret',incognito:false};
function worker(navigator={}){
  const rules=new Map(),grants=new Set(),calls=[],messages=[];
  const local={['site:'+origin]:{target:-1,limitMiB:512,unknown:'private'}};
  const chrome={
    storage:{local:{get:async()=>local,set:async patch=>Object.assign(local,patch),setAccessLevel(){}},onChanged:event()},
    tabs:{onRemoved:event(),get:async()=>tab,query:async()=>[tab],sendMessage:async(id,m)=>messages.push(m)},
    runtime:{onInstalled:event(),onConnect:event(),onMessage:event(),id:'id',getURL:s=>'chrome-extension://id/'+s},
    permissions:{
      onRemoved:event(),contains:async({origins})=>origins.every(o=>grants.has(o)),
      remove:async({origins})=>grants.delete(origins[0])
    },
    scripting:{
      getRegisteredContentScripts:async({ids}={})=>[...rules.values()].filter(r=>!ids||ids.includes(r.id)),
      registerContentScripts:async scripts=>scripts.forEach(r=>rules.set(r.id,r)),
      unregisterContentScripts:async({ids})=>ids.forEach(id=>rules.delete(id)),
      executeScript:async options=>calls.push(options)
    }
  };
  const ctx=vm.createContext({chrome,URL,navigator,crypto,ArrayBuffer,importScripts:file=>vm.runInContext(read('dist/universal/'+file),ctx)});
  vm.runInContext(read('dist/universal/worker.js'),ctx);
  const content={id:'id',tab,origin,url:tab.url,frameId:0,documentId:'doc'};
  const send=(msg,sender={id:'id',url:popup})=>new Promise(resolve=>{
    if(!chrome.runtime.onMessage.emit(msg,sender,resolve).some(Boolean))resolve();
  });
  const change=(action,sender)=>send({type:'access',origin,tabId:8,action},sender);
  const auto=extra=>send({type:'vprokAuto'},{...content,...extra});
  return {chrome,change,auto,send,grants,rules,calls,messages,content,local};
}
test('only the popup can register a granted host, with no path, wildcard subdomains or port',async()=>{
  const w=worker();
  assert.equal(await w.change('on'),false);
  w.grants.add(pattern);
  assert.equal(await w.change('on',w.content),undefined);
  assert.equal(w.rules.size,0);
  assert.equal(await w.change('on'),true);
  assert.equal(await w.change('on'),true);
  assert.equal(w.rules.size,1);
  const [rule]=w.rules.values();
  assert.equal(rule.matches.join(),pattern);
  assert(rule.persistAcrossSessions);
  assert.equal(rule.js.join(),'bootstrap.js');
  assert(await w.change('status'));
  assert(await w.change('off'));
  assert(!w.grants.size && !w.rules.size);
  assert.equal(w.messages[0].hostname,'media.example');
  assert.equal(w.messages[0].type,'vprokDisconnect');
});
test('auto-attach is pinned to authorized documents, ignores private and unrelated frames',async()=>{
  const w=worker();
  w.grants.add(pattern);
  await w.auto();
  await w.change('on');
  await w.auto({tab:{...tab,incognito:true}});
  await w.auto({frameId:1,tab:{...tab,url:'https://other.example'}});
  await w.auto({origin:'null'});
  await w.auto({documentId:null});
  assert.equal(w.calls.length,0);
  await w.auto({frameId:2});
  assert.equal(w.calls.length,2);
  assert(w.calls.every(c=>c.target.documentIds.join()==='doc' && c.target.tabId===8));
  assert.equal(w.calls[0].world,'MAIN');
  assert(w.calls[1].files.includes('monitor.js'));
});
test('external permission revocation removes the persistent registration and stops the player',async()=>{
  const w=worker();
  w.grants.add(pattern);await w.change('on');
  w.grants.clear();
  w.chrome.permissions.onRemoved.emit();
  await flush();
  await w.auto();
  assert.equal(w.rules.size,0);
  assert.equal(w.calls.length,0);
  assert.equal(w.messages.at(-1).type,'vprokDisconnect');
});
test('universal worker returns only scoped preferences and ignores unrelated messages',async()=>{
  const w=worker();
  const msg={type:'vprokPrefs',origin,kind:'buffer'};
  assert.deepEqual({...await w.send(msg,w.content)},{target:-1,limitMiB:512,hybrid:true});
  w.local.cacheStorage='ram';
  assert.equal((await w.send(msg,w.content)).hybrid,false);
  for(const extra of [{origin:'null'},{frameId:2,tab:{id:2}},{url:'https://another.example/'}])
    assert.deepEqual({...await w.send(msg,{...w.content,...extra})},{});
  assert.equal(await w.send({...msg,kind:'unrelated'},w.content),undefined);
  assert.equal(await w.send({type:'other'},w.content),undefined);
});
test('bootstrap ignores nested foreign embeds, opaque frames and incognito',()=>{
  const seen=[];
  function init(ancestorOrigins,current=origin,incognito=false){
    const chrome={extension:{inIncognitoContext:incognito},runtime:{sendMessage:async m=>seen.push(m)}};
    vm.runInNewContext(read('dist/universal/bootstrap.js'),{chrome,origin:current,location:{origin,ancestorOrigins}});
  }
  init([origin,'https://another.example',origin]);init([],'null');init([],origin,true);
  assert.equal(seen.length,0);
  init([]);init([origin,origin]);
  assert.equal(seen.length,2);
});
function player(w,id,incognito=false){
  const port={name:'vprok-player',sender:{...w.content,documentId:'doc'+id,tab:{...tab,id,incognito}},
    onMessage:event(),onDisconnect:event(),postMessage:m=>port.current=m};
  w.chrome.runtime.onConnect.emit(port);
  port.vote=extra=>port.onMessage.emit({score:10,limit:1024,...extra});
  return port;
}
function opfs(){
  const files=new Map();
  function dir(prefix=''){
    return {
      async removeEntry(name){
        const path=prefix+name;
        for(const key of files.keys())if(key===path || key.startsWith(path+'/'))files.delete(key);
      },
      async getDirectoryHandle(name){return dir(prefix+name+'/')},
      async getFileHandle(name){
        const path=prefix+name;
        return {
          async createWritable(){
            return {async write(bytes){files.set(path,bytes.slice(0))},async close(){}};
          },
          async getFile(){
            const data=files.get(path);
            return {size:data.byteLength,arrayBuffer:async()=>data.slice(0)};
          }
        };
      }
    };
  }
  return {files,storage:{getDirectory:async()=>dir()}};
}
async function disk(port,op,id=1,data){
  port.current=null;
  port.onMessage.emit({disk:{op,id,data,seq:3}});
  await flush();
  return port.current;
}
test('worker scopes temporary files to an elected non-private port, clears stale files and releases on close',async()=>{
  const fs=opfs(),w=worker(fs);await flush();
  fs.files.set('vprok-queue-v1/orphan/1',new ArrayBuffer(1));
  fs.files.set('unrelated/1',new ArrayBuffer(1));
  const a=player(w,1),b=player(w,2),priv=player(w,3,true);
  a.vote({hybrid:true});b.vote({hybrid:true});priv.vote({hybrid:true});
  const bytes=new Uint8Array([11,22]).buffer;
  assert.equal(await disk(priv,'put',1,bytes),null);
  assert.equal((await disk(a,'put',1,bytes)).ok,true);
  assert.equal(fs.files.size,2);assert(fs.files.has('unrelated/1'));
  assert.equal((await disk(b,'get')).ok,false);
  assert.equal((await disk(a,'put','../x',bytes)).ok,false);
  assert.equal((await disk(a,'put',2,{})).ok,false);
  assert.equal((await disk(a,'put',1,bytes)).ok,false);
  assert.deepEqual((await disk(a,'get')).data,bytes);
  await disk(a,'drop');assert.equal(fs.files.size,1);
  await disk(a,'put',2,bytes);a.onDisconnect.emit();await flush();
  assert.equal(fs.files.size,1);
});
test('losing the election, leaving hybrid mode and disconnect during a write release disk files',async()=>{
  const fs=opfs(),w=worker(fs);await flush();
  const a=player(w,1),b=player(w,1);
  a.vote({hybrid:true});b.vote({hybrid:true,score:5});
  const payload=new ArrayBuffer(10);
  assert.equal(await disk(b,'put',1,payload),null);
  await disk(a,'put',1,payload);assert.equal(fs.files.size,1);
  b.vote({hybrid:true,score:20});await flush();assert.equal(fs.files.size,0);
  await disk(b,'put',1,payload);assert.equal(fs.files.size,1);
  b.vote({hybrid:false,score:20});await flush();assert.equal(fs.files.size,0);
  assert.equal(await disk(b,'put',2,payload),null);
  b.vote({hybrid:true,score:20});
  const write=disk(b,'put',3,payload);b.onDisconnect.emit();await write;assert.equal(fs.files.size,0);
});
test('shared budget favors foreground playback, preserves stored segments and releases closed tabs',async()=>{
  const w=worker();await flush();
  const a=player(w,1),b=player(w,2);
  a.vote({playing:true,foreground:true});b.vote();
  assert(a.current.budget>b.current.budget);
  assert.equal(a.current.budget+b.current.budget,1024);
  a.vote({used:700});b.vote({playing:true,foreground:true});
  assert(a.current.budget>=700);
  assert.equal(a.current.budget+b.current.budget,1024);
  a.vote({idle:true,used:200});
  assert.equal(a.current.budget,200);
  assert.equal(b.current.budget,824);
  a.onDisconnect.emit();
  assert.equal(b.current.budget,1024);
});
test('one winner per tab, site caps, live pool resizing and fallback for invalid limits',async()=>{
  const w=worker();await flush();
  const a=player(w,1),b=player(w,1),c=player(w,2);
  a.vote();b.vote({score:15,limit:256});c.vote();
  assert(!a.current.enabled && b.current.enabled);
  assert.equal(b.current.budget,256);
  assert.equal(c.current.budget,768);
  const resize=value=>w.chrome.storage.onChanged.emit({poolMiB:{newValue:value}},'local');
  resize(256);
  assert.equal(b.current.budget+c.current.budget,256);
  resize(-1);
  assert.equal(b.current.budget+c.current.budget,1024);
  b.onDisconnect.emit();
  assert(a.current.enabled);
  c.vote({limit:0});
  assert.equal(a.current.budget,1024);
});

const frame='https://player.example:8443', framePattern='https://player.example/*';
function embedded(w,parent=origin){
  return {...w.content,tab:{...tab,url:parent+'/show'},origin:frame,url:frame+'/video',
    frameId:4,documentId:'frame-doc'};
}
async function allowPair(w){
  w.grants.add(pattern);w.grants.add(framePattern);
  assert.equal(await w.send({type:'access',action:'on',origin,tabId:8,frame}),true);
}
test('an embed is authorized only together with the exact parent and both grants',async()=>{
  const w=worker(),send=(s=embedded(w),parent=origin)=>w.send({type:'vprokEmbed',parent},s);
  w.grants.add(pattern);
  assert.equal(await w.send({type:'access',action:'on',origin,tabId:8,frame}),false);
  assert.equal(w.rules.size,0);
  await allowPair(w);
  assert.equal(w.rules.size,2);
  assert.equal((await w.send({type:'access',action:'frames',origin,tabId:8})).join(),frame);
  assert(!JSON.stringify([...w.rules.values()]).includes('secret'));
  await send(embedded(w,'https://unrelated.example'));
  await send(embedded(w,'https://media.example'),'https://media.example');
  await send({...embedded(w),tab:{...tab,incognito:true}});
  await send({...embedded(w),documentId:null});
  await send({...embedded(w),origin:'https://player.example',url:'https://player.example/video'});
  await w.auto(embedded(w));
  assert.equal(w.calls.length,0);
  await send();
  assert.equal(w.calls.length,2);
  assert(w.calls.every(c=>c.target.documentIds.join()==='frame-doc'));
  const msg={type:'vprokPrefs',origin,kind:'buffer'};
  assert.equal((await w.send(msg,embedded(w))).target,-1);
  assert.deepEqual({...await w.send({...msg,origin:frame},embedded(w))},{});
  w.grants.delete(framePattern);
  assert.deepEqual({...await w.send(msg,embedded(w))},{});
  w.chrome.permissions.onRemoved.emit();
  await flush();
  assert.equal(w.rules.size,1);
  assert.equal(w.messages.at(-1).parent,origin);
  assert.equal(w.messages.at(-1).frame,frame);
  assert(w.grants.has(pattern));
});

test('removing a site preserves player grants shared with a different site',async()=>{
  const w=worker();
  await allowPair(w);
  const second='https://movies.example';
  const msg={type:'access',action:'on',tabId:8,origin:second,frame};
  w.chrome.tabs.get=async()=>({...tab,url:second+'/video'});
  w.grants.add(second+'/*');
  assert(await w.send(msg));
  w.chrome.tabs.get=async()=>tab;
  assert(await w.change('off'));
  assert(w.grants.has(framePattern) && !w.grants.has(pattern));
  assert.equal(w.rules.size,2);
  w.chrome.tabs.get=async()=>({...tab,url:second+'/video'});
  assert(await w.send({...msg,action:'forget'}));
  assert(!w.grants.has(framePattern));
  assert(w.grants.has(second+'/*'));
  assert.equal(w.rules.size,1);
});

test('the scheduler retains the first authorized vote but never accepts an unpaired frame',async()=>{
  const w=worker();await allowPair(w);
  function open(sender){
    const port={name:'vprok-player',sender,onMessage:event(),onDisconnect:event(),
      disconnect(){port.closed=true;port.onDisconnect.emit()},postMessage:m=>port.report=m};
    w.chrome.runtime.onConnect.emit(port);
    port.onMessage.emit({score:10,limit:512});
    return port;
  }
  const ok=open(embedded(w)),other=open(embedded(w,'https://other.example'));
  await flush();
  assert.equal(ok.report.enabled,true);assert.equal(ok.report.budget,512);
  assert(other.closed && !other.report);
});

test('embed bootstrap filters unrelated, opaque, nested, private and hidden contexts',async()=>{
  const sent=[];
  function run(parents,options={}){
    const chrome={extension:{inIncognitoContext:options.private},runtime:{sendMessage:async m=>sent.push(m)}};
    vm.runInNewContext(read('dist/universal/embed.js'),{chrome,origin:options.origin||frame,
      location:{origin:frame,ancestorOrigins:parents},innerWidth:options.hidden?0:640,innerHeight:360});
  }
  run([]);run([origin,origin]);run([frame]);run(['http://parent.example']);
  run([origin],{private:true});run([origin],{origin:'null'});run([origin],{hidden:true});
  assert.equal(sent.length,0);
  run([origin]);
  assert.deepEqual({...sent[0]},{type:'vprokEmbed',parent:origin});
});

test('registration failure rolls back unused permission and preserves existing site access',async()=>{
  const w=worker();
  w.grants.add(pattern);
  assert(await w.change('on'));
  w.grants.add(framePattern);
  w.chrome.scripting.registerContentScripts=async()=>{throw Error('registration failed')};
  assert.equal(await w.send({type:'access',action:'on',origin,tabId:8,frame}),false);
  assert.equal(w.rules.size,1);assert(w.grants.has(pattern));assert(!w.grants.has(framePattern));
});
test('after update, restore saved rules and reconnect only permitted documents without navigating',async()=>{
  const w=worker();await allowPair(w);
  assert.equal(w.local.savedAccess.length,2);
  assert(!JSON.stringify(w.local.savedAccess).includes('secret'));
  w.rules.clear();
  const injected=[];
  w.chrome.tabs.query=async()=>[tab,{...tab,id:9,incognito:true},{...tab,id:10,discarded:true},
    {id:11,url:'https://other.example/page'}];
  w.chrome.scripting.executeScript=async options=>{
    if(options.target.documentIds) {if(options.func) injected.push(options);return []}
    assert.equal(options.target.tabId,tab.id);
    return [[origin,[]],[frame,[origin]],[frame,['https://other.example']],[frame,[origin,origin]],
      ['https://other.example',[origin]]].map(([here,ancestorOrigins],i)=>({
      documentId:'doc'+i,frameId:i,result:vm.runInNewContext('('+options.func+')(...args)',{
        origin:here,location:{origin:here,ancestorOrigins},args:options.args
      })
    }));
  };
  await Promise.all(w.chrome.runtime.onInstalled.emit({reason:'update'}));
  assert.equal(w.rules.size,2);
  assert.deepEqual(injected.map(o=>[o.target.documentIds[0],o.args[0]]),[['doc0',false],['doc1',true]]);
  const logs=[];
  for(const [index,options] of injected.entries()){
    const context={vprokSession:{current:()=>true,version:'2.1.1'},vprokMonitor:true,
      innerWidth:620,innerHeight:400,location:{ancestorOrigins:[origin]},args:options.args,
      console:{info:m=>logs.push(m)},chrome:{runtime:{getManifest:()=>({version:'2.1.1'}),
        sendMessage:m=>w.send(m,index?embedded(w):w.content)}}};
    await vm.runInNewContext('('+options.func+')(...args)',context);
  }
  assert.deepEqual(logs,['[Впрок 2.1.1] Страница · связь восстановлена','[Впрок 2.1.1] Плеер · связь восстановлена']);
  w.rules.clear();w.grants.delete(framePattern);injected.length=0;
  await Promise.all(w.chrome.runtime.onInstalled.emit({reason:'update'}));
  assert.equal(w.rules.size,1);assert.equal(injected.length,1);
  assert.equal(w.local.savedAccess.length,1);
});

test('rewind history only yields space to competing tabs within the pool',async()=>{
  const w=worker();await flush();
  const a=player(w,1),b=player(w,2);
  a.vote({idle:true,used:1024,reclaimable:768});
  assert.equal(a.current.budget,1024);
  b.vote({foreground:true,playing:true,used:512});
  assert(a.current.budget>=256 && b.current.budget>=512);
  assert.equal(a.current.budget+b.current.budget,1024);
});
