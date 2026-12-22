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
function worker(){
  const rules=new Map(),grants=new Set(),calls=[],messages=[];
  const local={['site:'+origin]:{target:-1,limitMiB:512,unknown:'private'}};
  const chrome={
    storage:{local:{get:async()=>local,setAccessLevel(){}},onChanged:event()},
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
  const ctx=vm.createContext({chrome,URL,importScripts:file=>vm.runInContext(read('dist/universal/'+file),ctx)});
  vm.runInContext(read('dist/universal/worker.js'),ctx);
  const content={id:'id',tab,origin,url:tab.url,frameId:0,documentId:'doc'};
  const send=(msg,sender={id:'id',url:popup})=>new Promise(resolve=>{
    if(!chrome.runtime.onMessage.emit(msg,sender,resolve).some(Boolean))resolve();
  });
  const change=(action,sender)=>send({type:'access',origin,tabId:8,action},sender);
  const auto=extra=>send({type:'vprokAuto'},{...content,...extra});
  return {chrome,change,auto,send,grants,rules,calls,messages,content};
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
  assert.deepEqual({...await w.send(msg,w.content)},{target:-1,limitMiB:512});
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
function player(w,id){
  const port={name:'vprok-player',sender:{...w.content,documentId:'doc'+id,tab:{...tab,id}},
    onMessage:event(),onDisconnect:event(),postMessage:m=>port.current=m};
  w.chrome.runtime.onConnect.emit(port);
  port.vote=extra=>port.onMessage.emit({score:10,limit:1024,...extra});
  return port;
}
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
