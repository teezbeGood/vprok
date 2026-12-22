const fs=require('node:fs'), vm=require('node:vm'), assert=require('node:assert/strict');
const {test}=require('node:test');
const path = require('node:path');
const file = name => fs.readFileSync(path.join(__dirname, '..', 'dist', 'universal', name), 'utf8');
const sleep=()=>new Promise(resolve=>setImmediate(resolve));
function setup(origin='https://watch.example', initial={target:0},customize=()=>{}){
 const out={requests:[],network:[]};
 const scope=new EventTarget(), doc=new EventTarget();
 let ranges=[[0,36]];
 const video={isConnected:true,addEventListener(){},removeEventListener(){},paused:true,currentTime:1,duration:66,getClientRects:()=>[{}],
   get buffered(){return {length:ranges.length,start:i=>ranges[i][0],end:i=>ranges[i][1]}}};
 doc.querySelector=()=>video;
 doc.querySelectorAll=()=>[video];
 class Base {
   constructor(){this.stats={loading:{}}}
   load(ctx,opts,cb){out.network.push(ctx.url);cb.onSuccess({data:new Uint8Array([77]).buffer},this.stats,ctx,null);}
   abort(){} destroy(){}
 }
 const config={maxBufferLength:30,maxMaxBufferLength:60,loader:Base};
 const details={live:false,fragments:Array.from({length:11},(_,i)=>({type:'main',sn:i,url:'https://example.test/'+i,start:i*6,duration:6}))};
 const engine={hlsjs:{media:video,config,latestLevelDetails:details}};
 scope.player={flowApi:{engine}};
 const chrome={storage:{local:{get:async()=>initial},onChanged:{addListener:f=>out.change=f}},runtime:{onMessage:{addListener:f=>out.reader=f}}};
 const fetch=async(url,{signal})=>{
  out.requests.push(url);out.onRequest?.();
  if(out.reject) throw Error('failed');
  if(out.hold) await new Promise((r,j)=>signal.addEventListener('abort',()=>{out.aborted=true;j(Error('cancel'))}));
  const data=out.testData ?? new Uint8Array([42,43]).buffer;
  let done=false;
  return {status:200,headers:{get:()=>null},body:{getReader:()=>({
   async read(){
     if(done) return {done:true};
     done=true;
     return {value:{buffer:data,byteLength:data.byteLength,byteOffset:0}};
   },
   releaseLock(){}
  })}};
 };
 const prefs={...initial};
 const VprokPrefs={
   read:async(_,origin)=>origin==='https://watch.example'?prefs:prefs['site:'+origin]||{},
   listen(fn){out.change=changes=>{
     for(const [key,c] of Object.entries(changes))prefs[key]=c.newValue;
     fn({buffer:true});
   }},
   election(fn){let was=false;return score=>{if(was!==!!score){was=!!score;fn(was)}}}
 };
 const env={VprokPrefs,crypto,document:doc,location:{hostname:"kodikplayer.com",ancestorOrigins:[origin]},window:scope,setInterval:()=>1,clearInterval(){},setTimeout,clearTimeout,performance,AbortController,CustomEvent,fetch,chrome};
 customize({env,scope,doc,video,engine,config,details,out});
 vm.runInNewContext(file('player.js'),env);
 vm.runInNewContext(file('settings.js'),env);
 vm.runInNewContext(file('monitor.js'),env);
 Object.assign(out,{limit:n=>out.change({limitMiB:{newValue:n}},'local'),video,config,details,engine,setRanges:r=>ranges=r,set:n=>out.change({target:{newValue:n}},'local'),
 read:()=>{let result;out.reader({type:'readBuffer'},null,r=>result=r);return result},
 load:(i,cb={})=>{
   const f=details.fragments[i], l=new config.fLoader(config);
   l.load({url:f.url,frag:f,responseType:'arraybuffer'}, {}, {onSuccess(){},...cb});return l;
 }});
 return out;
}
test('manifest paths exist and stay scoped',()=>{
 const m=JSON.parse(file('manifest.json'));
 assert.deepEqual(m.permissions,['storage','activeTab','scripting']);
 assert.equal(m.content_scripts,undefined);
 assert.equal(m.host_permissions,undefined);
 assert.deepEqual(m.optional_host_permissions,['https://*/*']);
 assert(file(m.background.service_worker).length);
});
test('default off, restore and count only contiguous ranges',async()=>{
 const s=setup();await sleep();s.setRanges([[0,36],[50,66]]);assert.equal(s.read().ahead,35);
 s.set(300);await sleep();assert.equal(s.config.maxBufferLength,300);assert.equal(s.config.maxMaxBufferLength,300);
 s.set(0);await sleep();assert.equal(s.config.maxBufferLength,30);assert.equal(s.config.maxMaxBufferLength,60);assert.equal(s.requests.length,0);
});
test('on pause prefetch through end and read cached data through the loader',async()=>{
 const s=setup();await sleep();s.set(-1);await sleep();
 assert.equal(s.requests.length,5);assert.equal(s.read().extra,30);assert.equal(s.read().state,'end');
 let value; s.load(6,{onSuccess:r=>value=new Uint8Array(r.data)[0]});await sleep();
 assert.equal(value,42);assert.equal(s.read().hits,1);assert.equal(s.network.length,0);
 s.setRanges([[0,42]]);assert.equal(s.read().extra,24);assert.equal(s.read().bytes,8);
 s.load(2);assert.equal(s.network.length,1);
 s.set(0);await sleep();assert.equal(s.config.fLoader,undefined);
});
test('weak network: priority to playback and fallback on errors',async()=>{
 const s=setup();await sleep();s.video.paused=false;s.setRanges([[0,6]]);s.set(-1);await sleep();assert.equal(s.requests.length,0);
 s.setRanges([[0,36]]);s.reject=true;s.read();await sleep();assert.equal(s.read().state,'retry');
 s.load(6);assert.equal(s.network.length,1);assert.equal(s.requests.length,1);
});
test('seek, quality switch, abort and cleanup',async()=>{
 const s=setup();await sleep();s.set(-1);await sleep();s.video.paused=false;s.video.currentTime=49;s.setRanges([[48,54]]);assert.equal(s.read().bytes,4);assert.equal(s.read().extra,12);
 s.video.currentTime=1;s.setRanges([[0,36]]);s.read();await sleep();
 let aborted=false;const l=s.load(6,{onAbort:()=>aborted=true,onSuccess:()=>assert.fail()});l.abort();await sleep();assert(aborted);
 s.details.fragments=s.details.fragments.map(f=>({...f,url:f.url+'-new'}));s.hold=true;assert.equal(s.read().bytes,0);
 assert(s.requests.at(-1).endsWith('-new'));s.set(0);await sleep();assert(s.aborted);
});
test('no caching for live or protected media, no other hosts',async()=>{
 const s=setup();await sleep();s.details.live=true;s.set(-1);await sleep();assert.equal(s.read().state,'limited');
 s.details.live=false;s.details.fragments[6].encrypted=true;assert.equal(s.read().state,'limited');assert.equal(s.requests.length,0);
 const other=setup('https://example.org',{target:-1});
 await sleep();
 assert.equal(other.read().actual,0);
 assert.equal(other.requests.length,0);
});
test('playback can join a foreground segment already in flight without fetching twice',async()=>{
 const s=setup();await sleep();const started=new Promise(resolve=>s.onRequest=resolve);s.set(-1);await started;
 let value; s.load(6,{onSuccess:r=>value=new Uint8Array(r.data)[0]});
 await sleep();assert.equal(value,42);assert.equal(s.network.length,0);assert.equal(s.requests.length,5);
});
async function openPopup(session, storage) {
 const els={}, buttons=[0,120,300,-1].map(value=>({value,setAttribute(){}}));
 const document={querySelector:key=>els[key]??={setAttribute(k,v){this[k]=v},getAttribute(k){return this[k]},options:[],toggleAttribute(){},add(o){this.options.push(o)}},querySelectorAll:()=>buttons};
 class Option { constructor(text,value){Object.assign(this,{text,value});} }
 const key='site:https://watch.example';
 const chrome={runtime:{getManifest:()=>JSON.parse(file('manifest.json'))},tabs:{query:async()=>[{id:1,url:"https://watch.example/6030.html"}],sendMessage:async()=>session.read()},
   storage:{local:{get:async()=>({...storage,[key]:storage}),set:async change=>{
     change=change[key]||change;
     Object.assign(storage,change);
     if ('limitMiB' in change) session.limit(change.limitMiB);
     if ('target' in change) session.set(change.target);
   }}}};
 document.getElementById=id=>document.querySelector('#'+id);
 document.documentElement={dataset:{}};
 document.addEventListener=()=>{};
 document.querySelectorAll=selector=>selector==='nav button'?buttons:[];
 const context=vm.createContext({chrome,document,Option,URL,setInterval(){},window:{scrollTo(){}},
   matchMedia:()=>({matches:true,addEventListener(){}})});
 for(const [,src] of file('popup.html').matchAll(/<script src="([^"]+)"/g)){
   vm.runInContext(file(src),context);
 }
 await sleep();
 return {els,buttons};
}

test('popup shows real player and cache times and hit counter',async()=>{
 const s=setup();await sleep();s.set(-1);await sleep();s.load(6);await sleep();
 const {els}=await openPopup(s,{target:-1});
 assert.equal(els['#version'].textContent, JSON.parse(file('manifest.json')).version_name || JSON.parse(file('manifest.json')).version);
 assert.equal(els['#time'].textContent,'1:05');assert.match(els['#hits'].textContent,/Из кеша · 1/);
 assert.equal(els['#extra'].textContent,'В кеше 0:30');
});

const MiB = 1024 * 1024;
function series(sizeMiB = 16) {
 const s = setup();
 s.testData = {byteLength:sizeMiB * MiB, slice:()=>new Uint8Array([42]).buffer};
 s.details.fragments = Array.from({length:310}, (_,i)=>({
   type:'main',sn:i,url:'https://example.test/'+i,start:i*6,duration:6
 }));
 s.video.duration=310*6;
 return s;
}

test('all presets enforce the byte ceiling, including 4 GiB without integer overflow',async()=>{
 for (const limit of [256,512,1024,2048,4096]) {
   const s=series();await sleep();s.limit(limit);s.set(-1);await sleep();
   assert.equal(s.read().bytes,limit*MiB);
   assert.equal(s.read().state,'full');
   assert.equal(s.requests.length,limit/16);
 }
});

test('live resizing preserves nearest segments and does not download them again',async()=>{
 const s=series();await sleep();s.limit(256);s.set(-1);await sleep();
 s.load(6);await sleep();
 s.limit(1024);await sleep();
 assert.equal(s.requests.length,64);
 assert.equal(new Set(s.requests).size,64);
 s.limit(256);await sleep();
 assert.equal(s.read().bytes,256*MiB);
 assert.equal(s.read().extra,16*6);
 assert.equal(s.read().hits,1);
 s.load(6);s.load(21);await sleep();
 assert.equal(s.read().hits,3);
 assert.equal(s.network.length,0);
 s.setRanges([[0,42]]);s.read();await sleep();
 assert.equal(s.requests.length,65);
 assert.equal(s.requests.at(-1),'https://example.test/22');
});

test('partial capacity does not cause repeated downloads on a paused tab',async()=>{
 const s=series(15);await sleep();s.limit(256);s.set(-1);await sleep();
 for(let i=0;i<5;i++){assert.equal(s.read().state,'full');await sleep();}
 assert.equal(s.read().bytes,255*MiB);
 assert.equal(s.requests.length,18);
 s.limit(512);await sleep();assert.equal(s.read().bytes,510*MiB);
});

test('shrinking during a request cancels the tail and stops at the new limit',async()=>{
 const s=series();await sleep();s.limit(512);s.set(-1);await sleep();
 s.hold=true;s.limit(2048);await sleep();s.limit(256);await sleep();
 assert(s.aborted);assert.equal(s.read().bytes,256*MiB);assert.equal(s.read().state,'full');
});

test('old settings, invalid limits and toggling modes retain a sensible cap',async()=>{
 const s=series();await sleep();s.set(-1);await sleep();
 assert.equal(s.read().bytes,512*MiB);
 s.limit(999999);await sleep();assert.equal(s.read().bytes,512*MiB);
 s.limit(512);s.set(120);await sleep();assert.equal(s.read().bytes,0);s.set(-1);await sleep();
 assert.equal(s.read().bytes,512*MiB);
});

test('popup changes apply immediately, persist on reopen and suggest the next suitable limit',async()=>{
 const s=series(3);await sleep();s.set(-1);await sleep();
 const storage={target:-1,limitMiB:2048};
 const {els,buttons}=await openPopup(s,storage);
 const select=els['#limit'];
 assert.equal(select.value,'2048');
 assert.equal(select.options.length,5);
 select.value='256';await select.onchange();await sleep();
 assert.equal(storage.limitMiB,256);
 assert.equal(s.read().bytes,255*MiB);
 assert.equal(els['#space'].title,'99 %');
 assert.match(els['#hint'].textContent,/1 ГиБ/);
 const again=await openPopup(s,storage);
 assert.equal(again.els['#limit'].value,'256');
 await buttons[0].onclick();assert.equal(els['#cache'].hidden,true);
 await buttons[3].onclick();assert.equal(els['#cache'].hidden,false);
 assert.equal(select.value,'256');
});

test('stored limit and enabled mode apply when opening a new video',async()=>{
 const s=setup('https://watch.example',{target:-1,limitMiB:512});
 const fixture=series();
 s.testData=fixture.testData;
 s.details.fragments=fixture.details.fragments;
 await sleep();assert.equal(s.read().bytes,512*MiB);
});

test('Kodik across sites is opt-in and loads only site-specific settings', async()=>{
 const site = 'https://shows.example';
 const s=setup(site,{target:-1,['site:'+site]:{target:300}});
 await sleep();
 assert.equal(s.read().engine,'Kodik');
 assert.equal(s.read().actual,300);
 s.set(-1);
 assert.equal(s.read().actual,300);
 s.change({['site:'+site]:{newValue:{target:-1}}},'local');
 await sleep();
 assert.equal(s.read().extra,30);
 s.change({['site:'+site]:{}},'local');await sleep();
 assert.equal(s.config.maxBufferLength,30);
 assert.equal(s.config.fLoader,undefined);
});

test('temporary pause keeps hits and resumes in order without refetching',async()=>{
 const s=series();
 await sleep();s.limit(256);s.set(-1);await sleep();
 const hold=held=>s.reader({type:'holdBuffer',instance:s.read().instance,held},null,()=>{});
 hold(true);s.limit(512);await sleep();
 assert.equal(s.read().state,'held');
 assert.equal(s.requests.length,16);s.load(6);await sleep();
 assert.equal(s.read().hits,1);
 hold(false);await sleep();
 assert.equal(s.requests.length,32);
 assert.equal(new Set(s.requests).size,32);
});

test('offline and metered mode stop extra requests, foreground keeps its loader',async()=>{
 const navigator={onLine:false,connection:{saveData:false}};
 const s=setup(undefined,{target:-1},({scope})=>scope.navigator=navigator);
 await sleep();assert.equal(s.read().state,'offline');
 navigator.onLine=true;navigator.connection.saveData=true;
 assert.equal(s.read().state,'saveData');assert.equal(s.requests.length,0);
 s.load(6);assert.equal(s.network.length,1);
 navigator.connection.saveData=false;s.read();await sleep();
 assert.equal(s.read().state,'end');
});

function generic(prepare,initial={target:-1}) {
 const site='https://media.example';
 return setup(site,{['site:'+site]:initial},ctx=>{
   ctx.env.location={hostname:'media.example',origin:site,ancestorOrigins:[]};
   delete ctx.scope.player;
   prepare(ctx);
 });
}
test('direct hls.js and Flowplayer attach only to the chosen visible media',async()=>{
 for(const kind of ['hls.js','Flowplayer']) {
   const s=generic(({scope,engine})=>{
     if(kind==='hls.js')scope.hls=engine.hlsjs;
     else scope.player={flowApi:{engine}};
   });
   await sleep();assert.equal(s.read().engine,kind);assert.equal(s.read().extra,30);
   s.video.getClientRects=()=>[];assert.equal(s.read(),undefined);
   assert.equal(s.config.maxBufferLength,30);
 }
 const other=generic(({scope,engine})=>scope.hls={...engine.hlsjs,media:{}});
 await sleep();assert.equal(other.read().engine,'HTML5');assert.equal(other.requests.length,0);
});

test('direct MP4 uses a reversible hint only, unsupported and protected media stay untouched',async()=>{
 const s=generic(({video})=>Object.assign(video,{currentSrc:'https://cdn.example/film.MP4?name=clip',
   preload:'metadata',getAttribute(){return this.preload},setAttribute(k,v){this[k]=v},removeAttribute(){this.preload=null}}));
 await sleep();assert.equal(s.read().engine,'MP4');assert.equal(s.video.preload,'auto');
 s.video.mediaKeys={};assert.equal(s.read().engine,'HTML5');assert.equal(s.video.preload,'metadata');
 s.video.mediaKeys=null;s.video.currentSrc='blob:https://media.example/id';
 assert.equal(s.read().engine,'HTML5');assert.equal(s.requests.length,0);
});

test('oversized chunked responses abort before reaching the cache',async()=>{
 let cancelled=false;
 const s=generic(({scope,engine,env})=>{
   scope.hls=engine.hlsjs;
   env.fetch=async()=>({status:200,headers:{get:()=>null},body:{getReader:()=>({
     read:async()=>({value:{byteLength:17*MiB}}),cancel:async()=>{cancelled=true},releaseLock(){}
   })}});
 });
 await sleep();assert(cancelled);assert.equal(s.read().state,'limited');assert.equal(s.read().bytes,0);
});

test('Shaka and dash.js use the public VOD buffer API, restore owned values, never fetch',async()=>{
 for (const engine of ['Shaka','dash.js']) {
  let writes=0, live=false;
  const streaming={bufferingGoal:20,buffer:{bufferTimeDefault:12,bufferTimeAtTopQuality:20,bufferTimeAtTopQualityLongForm:55}};
  const s=generic(({scope,video})=>{
    scope.player=engine==='Shaka'?{
      isLive:()=>live,getMediaElement:()=>video,getConfiguration:()=>({streaming}),
      configure:opts=>{writes++;Object.assign(streaming,opts.streaming)}
    }:{
      isDynamic:()=>live,getVideoElement:()=>video,getSettings:()=>({streaming}),
      updateSettings:opts=>{writes++;Object.assign(streaming.buffer,opts.streaming.buffer)}
    };
  });
  await sleep();assert.equal(s.read().engine,engine);assert.equal(s.read().actual,120);assert.equal(writes,1);
  const mode=target=>s.change({'site:https://media.example':{newValue:{target}}},'local');
  mode(300);await sleep();assert.equal(s.read().actual,300);assert.equal(writes,2);
  if(engine==='dash.js')streaming.buffer.bufferTimeAtTopQuality=61;
  mode(0);await sleep();assert.equal(writes,3);
  assert.equal(streaming.bufferingGoal,20);assert.equal(streaming.buffer.bufferTimeDefault,12);
  if(engine==='dash.js')assert.equal(streaming.buffer.bufferTimeAtTopQuality,61);
  live=true;mode(300);await sleep();assert.equal(s.read().engine,'HTML5');assert.equal(writes,3);
  assert.equal(s.requests.length,0);
 }
});

test('a permanent HTTP refusal is not downloaded again and the normal player can recover',async()=>{
 let count=0;
 const s=generic(({scope,engine,env})=>{
   scope.hls=engine.hlsjs;
   env.fetch=async()=>{count++;return {status:403}};
 });
 await sleep();for(let i=0;i<5;i++)assert.equal(s.read().state,'limited');
 assert.equal(count,1);s.load(6);assert.equal(s.network.length,1);
});

test('a fast cache read does not report fictitious throughput to adaptive quality',async()=>{
 let clock=0;
 const s=generic(({scope,engine,env})=>{
   scope.hls=engine.hlsjs;
   env.performance={now:()=>clock};
   const old=env.fetch;
   env.fetch=async(...args)=>{clock+=5000;return old(...args)};
 });
 await sleep();let stats;
 s.load(6,{onSuccess:(data,info)=>{stats=info}});await sleep();
 assert.equal(stats.loading.end-stats.loading.start,5000);
 assert.equal(stats.bwEstimate,3.2);
});

test('a top-level lexical hls.js instance works even without a window property',async()=>{
 const s=generic(({env,engine})=>{
   env.current=engine.hlsjs;
   vm.runInNewContext('const hls=current;',env);
 });
 await sleep();assert.equal(s.read().engine,'hls.js');assert.equal(s.read().extra,30);
});

test('rebinding an active player keeps its loader, queue and manual download pause',async()=>{
 let world, cleared=0;
 const s=setup(undefined,{target:-1},({env})=>{
   world=env;
   env.Event=Event;
   env.clearInterval=timer=>{if(timer)cleared++};
   Object.assign(env.chrome.runtime,{id:'vprok',getManifest:()=>({version:'1.2.0'})});
   vm.runInNewContext(file('session.js'),env);
 });
 await sleep();
 s.reader({type:'holdBuffer',instance:s.read().instance,held:true},null,()=>{});
 const old=s.read(), loader=s.config.fLoader;
 assert.equal(old.held,true);assert.equal(old.bytes,10);
 world.chrome.runtime.id=undefined;
 let read;
 const replacement={...world,chrome:{storage:world.chrome.storage,runtime:{
   id:'vprok',getManifest:()=>({version:'1.2.1'}),onMessage:{addListener:fn=>read=fn}
 }}};
 for(const name of ['player','session','settings','monitor']) vm.runInNewContext(file(name+'.js'),replacement);
 assert.equal(cleared,1);
 // A read while storage is still initializing must not apply a temporary zero preset.
 read({type:'readBuffer'},null,()=>assert.fail('early reply'));
 assert.equal(s.config.fLoader,loader);
 await sleep();
 const result=await new Promise(resolve=>read({type:'readBuffer'},null,resolve));
 assert.equal(s.config.fLoader,loader);
 assert.equal(result.held,true);assert.equal(result.bytes,old.bytes);assert.equal(result.extra,old.extra);
 assert.equal(s.requests.length,5);
 s.load(6);await sleep();assert.equal(s.network.length,0);
});

test('a malformed playlist reusing the exact sequence and address cannot loop',async()=>{
  const s=setup();await sleep();
  const list=s.details.fragments;
  Object.assign(list[6],{sn:list[0].sn,url:list[0].url});
  s.set(-1);await sleep();
  assert.equal(s.read().state,'limited');assert.equal(s.requests.length,0);
});
test('an endless server error gets five attempts and leaves playback to the original loader',async()=>{
  let now=1000;
  const s=setup(undefined,{target:-1},({env,out})=>{
    env.Date={now:()=>now};out.reject=true;
  });
  await sleep();
  for(let i=0;i<8;i++){now+=70000;s.read();await sleep()}
  assert.equal(s.requests.length,5);assert.equal(s.read().state,'limited');
  s.load(6);assert.equal(s.network.length,1);
});
test('split responses retain only the received bytes and survive a detached playback copy',async()=>{
  const s=setup(undefined,{target:-1},({env})=>{
    env.fetch=async()=>{
      const packets=[new Uint8Array([99,42,43]).subarray(1),new Uint8Array([44])];
      return {status:200,headers:{get:()=>null},body:{getReader:()=>({
        read:async()=>packets.length?{value:packets.shift()}:{done:true},releaseLock(){}
      })}};
    };
  });
  await sleep();assert.equal(s.read().bytes,15);
  for(let i=0;i<2;i++){
    let data;
    s.load(6,{onSuccess:r=>{data=r.data}});await sleep();
    assert.deepEqual([...new Uint8Array(data)],[42,43,44]);
    structuredClone(data,{transfer:[data]});
  }
  assert.equal(s.network.length,0);assert.equal(s.read().hits,2);
});

test('public wrapper APIs use only the selected media and the same HLS queue',async()=>{
 const wrappers={
   DPlayer:({scope},hls)=>scope.dp={plugins:{hls}},
   Artplayer:({scope,video},hls)=>scope.art={video,hls},
   Clappr:({scope},hls)=>scope.clappr={core:{activePlayback:{hls}}},
   Vidstack:({video},hls)=>video.closest=()=>({provider:{instance:hls}}),
   'hls-video':({video},hls)=>video.getRootNode=()=>({host:{matches:t=>t==='hls-video',api:hls}})
 };
 for(const [name,attach] of Object.entries(wrappers)){
   const s=generic(ctx=>attach(ctx,ctx.engine.hlsjs));
   await sleep();assert.equal(s.read().engine,name);assert.equal(s.read().bytes,10);
   assert.equal(s.requests.length,5);
   const other=generic(ctx=>attach(ctx,{...ctx.engine.hlsjs,media:{}}));
   await sleep();assert.equal(other.read().engine,'HTML5');assert.equal(other.requests.length,0);
 }
});
test('open media components dispatch from the chosen video across a shadow root',async()=>{
 const s=generic(({video,doc,engine})=>{
   doc.querySelectorAll=sel=>sel==='video'?[]:[{shadowRoot:{querySelectorAll:s=>s==='video'?[video]:[]}}];
   video.localName='video';
   video.dispatchEvent=e=>{
     assert(e.composed && e.bubbles);
     Object.defineProperty(e,'composedPath',{value:()=>[video,doc]});
     return doc.dispatchEvent(e);
   };
   video.hls=engine.hlsjs;
 });
 await sleep();assert.equal(s.read().bytes,10);assert.equal(s.read().engine,'hls.js');
});
test('live and protected sources stay read-only even when a wrapper exposes hls',async()=>{
 for(const reason of ['protected','live','srcObject']){
   const s=generic(({scope,engine,video,details})=>{
     scope.player={get plugins(){throw Error('loading')}};
     scope.hls=engine.hlsjs;
     if(reason==='protected') video.mediaKeys={};
     if(reason==='live') details.live=true;
     if(reason==='srcObject') video.srcObject={};
   });
   await sleep();assert.equal(s.read().reason,reason==='protected'?reason:'live');
   assert.equal(s.requests.length,0);assert.equal(s.config.maxBufferLength,30);
 }
});
test('progressive files use the selected HTTPS source and restore the preload attribute',async()=>{
 for(const [file,expected] of [['a.webm?t=42','WebM'],['a.M4V','M4V'],['a.ogg','Ogg'],
    ['a.ogv','Ogg'],['stream','WebM'],['different','HTML5']]){
   const s=generic(({video})=>Object.assign(video,{
     currentSrc:'https://cdn.example/'+file,preload:'none',getAttribute(){return this.preload},
     setAttribute(k,v){this[k]=v},querySelectorAll:()=>[{src:'https://cdn.example/stream',type:'video/webm; codecs=vp9'}]
   }));
   await sleep();assert.equal(s.read().engine,expected);
   assert.equal(s.video.preload,expected==='HTML5'?'none':'auto');
   s.change({'site:https://media.example':{newValue:{target:0}}});await sleep();
   assert.equal(s.video.preload,'none');assert.equal(s.requests.length,0);
 }
});

test('separate hlsInstance works only for the same DPlayer or Artplayer video',async()=>{
 for (const [key,engine] of [['dp','DPlayer'],['art','Artplayer']]) {
   const s=generic(({scope,video,engine})=>{
     scope[key]={video};
     scope.hlsInstance=engine.hlsjs;
   });
   await sleep();assert.equal(s.read().engine,engine);assert.equal(s.read().extra,30);
   const other=generic(({scope,video,engine})=>{
     scope[key]={video};
     scope.hlsInstance={...engine.hlsjs,media:{}};
   });
   await sleep();assert.equal(other.read().engine,'HTML5');assert.equal(other.requests.length,0);
 }
});
test('legacy Clappr tunes the player without installing an incompatible loader',async()=>{
 const s=generic(({scope,engine})=>{
   engine.hlsjs.constructor={version:'0.13.2'};
   scope.player={core:{activePlayback:{_hls:engine.hlsjs}}};
 });
 await sleep();
 assert.equal(s.read().engine,'Clappr');assert.equal(s.read().bufferOnly,true);
 assert.equal(s.config.maxBufferLength,120);assert.equal(s.config.fLoader,undefined);
 assert.equal(s.requests.length,0);
 s.change({'site:https://media.example':{newValue:{target:0}}});await sleep();
 assert.equal(s.config.maxBufferLength,30);
});
test('a playable 80 ms offset at zero permits prefetch, actual gaps do not',async()=>{
 for(const [start,time,readyState,expected] of [[0.08,0,4,36],[0.08,0.000031,4,36-0.000031],[0.15,0.09,4,0],[0.08,0,1,0],[0.3,0,4,0],[1.08,1,4,0]]){
   const s=generic(({video,engine})=>Object.assign(video,{hls:engine.hlsjs,currentTime:time,readyState}));
   s.setRanges([[start,36]]);await sleep();
   assert.equal(s.read().ahead,expected);assert.equal(s.requests.length,expected?5:0);
 }
});
test('pausing the last of equal size videos retains its queue until another starts',async()=>{
 let first;
 const s=generic(({video,engine,doc})=>{
   Object.assign(video,{clientWidth:800,clientHeight:450,paused:false});
   first={...video,paused:true};
   video.hls=engine.hlsjs;
   doc.querySelectorAll=sel=>sel==='video'?[first,video]:[];
 });
 await sleep();assert.equal(s.read().bytes,10);
 s.video.paused=true;assert.equal(s.read().bytes,10);
 first.paused=false;assert.equal(s.read().engine,'HTML5');
 assert.equal(s.config.maxBufferLength,30);
});

test('prefetch speed uses successful transfers, never cache hits, and clears on a pause',async()=>{
 let now=0;
 const s=setup('https://watch.example',{target:-1},({env,out})=>{
   env.performance={now:()=>now};
   out.testData=new Uint8Array(6000).buffer;
   out.onRequest=()=>{now+=1000;if(out.requests.length===4)out.hold=true};
 });
 await sleep();
 assert.equal(s.read().rate,6000);
 assert.equal(s.read().density,1000);
 s.load(6);await sleep();
 const data=s.read();assert.equal(data.hits,1);assert.equal(data.rate,6000);
 s.reader({type:'holdBuffer',instance:data.instance,held:true},null,()=>{});
 await sleep();
 assert.equal(s.read().held,true);assert.equal(s.read().rate,0);assert.equal(s.read().density,0);
});
test('forecast uses only uncovered duration and disappears on partial or stale measurements',async()=>{
 const report={engine:'Kodik',actual:120,extra:24,bytes:24000,rate:6000,density:1000,
   ahead:36,remaining:660,state:'fetch',paused:true};
 const panel=async fields=>(await openPopup({read:()=>({...report,...fields})},{target:-1})).els;
 const p=await panel({});
 assert.equal(p['#eta'].textContent,'Осталось ≈ 1:40');
 assert.equal(p['#speed'].textContent,'6 КиБ/с');
 for(const patch of [{density:0},{rate:0},{remaining:null},{held:true},{state:'offline'},
     {state:'end'},{state:'retry'},{state:'full'},{density:2*MiB}]){
   assert.equal((await panel(patch))['#eta'].textContent,'');
 }
 const capped=await panel({density:MiB});
 assert.match(capped['#hint'].textContent,/1 ГиБ/);
});
test('no ETA until three completed segments and no stale speed after 15 seconds',async()=>{
 let now=0;
 const s=setup('https://watch.example',{target:-1},({env,out})=>{
   env.performance={now:()=>now};
   out.onRequest=()=>{now+=20;if(out.requests.length===3)out.hold=true};
 });
 await sleep();assert(s.read().rate>0);assert.equal(s.read().density,0);
 now+=16000;assert.equal(s.read().rate,0);
 s.set(0);await sleep();
});
test('locales, themes and cache limit reflect changes in the same popup',async()=>{
 const s=setup();await sleep();
 const storage={target:-1,language:'en',theme:'light'};
 const {els}=await openPopup(s,storage);
 assert.equal(els['#heading'].textContent,'Vprok');
 assert.equal(els['#modeTitle'].textContent,'Buffer target');
 assert.equal(els['#limit'].options[0].text,'256 MiB');
 els['#language'].value='ru';await els['#language'].onchange();await sleep();
 assert.equal(els['#heading'].textContent,'Впрок');
 assert.equal(els['#modeTitle'].textContent,'Сколько загружать вперёд');
 els['#theme'].value='dark';await els['#theme'].onchange();
 assert.equal(storage.theme,'dark');assert.equal(storage.language,'ru');
});
