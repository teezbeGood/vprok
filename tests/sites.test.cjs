const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const assert = require('node:assert/strict');
const {test} = require('node:test');
const read = file => fs.readFileSync(path.join(__dirname,'../dist/universal',file),'utf8');
const flush = () => new Promise(resolve=>setImmediate(resolve));

async function popup(engine,probe,report={},discovery={direct:false,frames:[]},incognito=false) {
  const elements = {}, buttons = [0,120,300,-1].map(value => ({value,setAttribute(){}}));
  const scans=[];
  const tab = {id:8,incognito,url:'https://another.example/show'};
  const storage = {target:-1,limitMiB:1024}, calls = [];
  let attached=false;
  const chrome = {
    runtime:{getManifest:()=>JSON.parse(read('manifest.json'))},
    tabs:{query:async()=>[tab],sendMessage:async()=>attached ?
      {engine,actual:120,extra:0,ahead:30,remaining:60,paused:true,...report}:null},
    scripting:{executeScript:async options=>{
      if(options.target.frameIds){
        scans.push(options);
        return [{documentId:'top',frameId:0,result:discovery}];
      }
      calls.push(options);
      if(options.func) return probe ? probe(options) : [{documentId:'doc-id',frameId:0,result:true}];
      if(options.files.includes('monitor.js'))attached=true;
      return [{documentId:'doc-id'}];
    }},
    storage:{session:{get:async()=>({})},local:{get:async()=>storage,set:async change=>Object.assign(storage,change)}}
  };
  const document = {createElement:()=>({}),querySelectorAll:()=>buttons,
    querySelector:key=>elements[key]??={add(){},append(button){this.child=button},setAttribute(){}}};
  const env = vm.createContext({document,chrome,URL,Option:class{},setInterval(){}});
  for (const file of ['i18n.js','settings.js','access.js','popup.js']) vm.runInContext(read(file),env);
  await flush();
  return {elements,buttons,storage,calls,tab,chrome,scans};
}

test('explicit attach only, pinned to the active document, with separate site settings',async()=>{
  const {elements,buttons,storage,calls}=await popup('hls.js');
  assert.equal(calls.length,0);
  assert.equal(elements['#connect'].hidden,false);
  assert.equal(elements['#options'].hidden,true);
  await elements['#connect'].onclick();await flush();
  assert.equal(calls.length,3);assert.equal(calls[1].world,'MAIN');
  assert.equal(calls[0].target.tabId,8);assert.equal(calls[1].target.documentIds[0],'doc-id');assert.equal(calls[2].target.documentIds[0],'doc-id');
  assert.equal(elements['#engine'].textContent,'hls.js');
  await buttons[1].onclick();await flush();
  assert.equal(storage.target,-1);
  assert.equal(storage['site:https://another.example'].target,120);
  assert.equal(Object.keys(storage).some(k=>k.includes('/show')),false);
});

test('navigation to another origin blocks manual connection',async()=>{
  const {tab,elements,calls}=await popup('hls.js');
  tab.url='https://changed.example/';
  await elements['#connect'].onclick();await flush();
  assert.equal(calls.length,0);assert.match(elements['#hint'].textContent,/Не удалось/);
});

test('the popup only offers modes that the selected engine supports',async()=>{
  for (const engine of ['MP4','M4V','WebM','Ogg','Shaka','dash.js','HTML5']) {
    const {elements,buttons}=await popup(engine);
    await elements['#connect'].onclick();await flush();
    assert.equal(elements['#options'].hidden,engine==='HTML5');
    assert.equal(buttons[1].hidden,['MP4','M4V','WebM','Ogg'].includes(engine));
    if (['MP4','M4V','WebM','Ogg'].includes(engine)) assert.equal(buttons[3].textContent,'Авто');
    else if(engine!=='HTML5')assert.equal(buttons[3].hidden,true);
  }
});

test('manual attach pins only same-origin media frames, excluding hidden, nested foreign and opaque ones',async()=>{
  const {elements,calls}=await popup('DPlayer',({func,args,target})=>{
    assert(target.allFrames);
    const [site]=args;
    function eligible(origin=site,ancestorOrigins=[site],width=600,media=true) {
      return vm.runInNewContext('('+func+')(site)', {site,origin,location:{origin:site,ancestorOrigins},
        window:{innerWidth:width,innerHeight:360},top:{},document:{querySelector:()=>media}});
    }
    return [true,eligible(),eligible('null'),eligible(site,[site,'https://another.test']),
      eligible(site,[site],0),eligible(site,[site],600,false)].map((result,frameId)=>
        ({documentId:String(frameId),result,frameId}));
  });
  await elements['#connect'].onclick();await flush();
  assert.deepEqual(calls.slice(1).map(c=>c.target.documentIds[0]).sort(),['0','0','1','1']);
});
test('restricted iframe access falls back to the current top document',async()=>{
  const {elements,calls}=await popup('WebM',({target})=>{
    if(target.allFrames)throw Error('no access');
    return [{documentId:'top',frameId:0,result:true}];
  });
  await elements['#connect'].onclick();await flush();
  assert.equal(calls.length,4);assert.equal(calls[2].target.documentIds[0],'top');
  assert.equal(elements['#engine'].textContent,'WebM');
});

test('legacy hls.js only offers the built-in buffer modes',async()=>{
  const {elements,buttons}=await popup('Clappr',null,{bufferOnly:true});
  await elements['#connect'].onclick();await flush();
  assert.equal(buttons[3].hidden,true);
  assert.equal(buttons[1].hidden,false);
  assert.equal(elements['#cache'].hidden,true);
});

test('multi-track streams have specific guidance, while live and protected media stay read-only',async()=>{
  for(const [engine,fields,expected] of [
    ['Kodik',{state:'limited',restriction:'audio'},/отдельной дорожкой/],
    ['HTML5',{reason:'live'},/Прямой эфир/],['HTML5',{reason:'protected'},/Защищённое/]
  ]){
    const {buttons,elements}=await popup(engine,null,fields);
    await elements['#connect'].onclick();await flush();
    await buttons[3].onclick();await flush();
    assert.match(elements['#hint'].textContent,expected);
    assert.equal(elements['#hold'].hidden,true);
  }
});

test('system theme changes, automatic languages and incognito overrides are isolated',async()=>{
  const nodes={},listeners={},session={},persistent={};
  const document={
    documentElement:{dataset:{}},querySelectorAll:()=>[],addEventListener(){},
    getElementById:id=>nodes[id]??={toggleAttribute(){}}
  };
  const chrome={
    tabs:{query:async()=>[{id:23,incognito:true}]},i18n:{getUILanguage:()=> 'en-GB'},
    storage:{session:{get:async()=>session,set:async patch=>Object.assign(session,patch)},
      local:{get:async()=>({...persistent}),set:async patch=>Object.assign(persistent,patch)}}
  };
  const media={matches:false,addEventListener(name,fn){listeners[name]=fn}};
  const env=vm.createContext({document,chrome,matchMedia:()=>media,window:{scrollTo(){}}});
  for(const file of ['i18n.js','appearance.js'])vm.runInContext(read(file),env);
  await flush();
  assert.equal(nodes.heading.textContent,'Vprok');
  assert.equal(nodes.openSettings.hidden,false);
  assert.equal(document.documentElement.dataset.theme,'light');
  media.matches=true;listeners.change();assert.equal(document.documentElement.dataset.theme,'dark');
  nodes.theme.value='light';await nodes.theme.onchange();listeners.change();
  nodes.language.value='ru';await nodes.language.onchange();
  assert.equal(nodes.heading.textContent,'Впрок');
  assert.equal(document.documentElement.dataset.theme,'light');
  assert.deepEqual({...session['appearance:23']},{theme:'light',language:'ru'});
  assert.deepEqual(persistent,{});
});

test('popup markup and browser metadata have both translations',()=>{
  const keys=['popup.html','privacy.html'].flatMap(file=>Array.from(read(file).matchAll(/data-(?:t|tip)="(\w+)"/g),m=>m[1]));
  const env=vm.createContext({chrome:{}});
  vm.runInContext(read('i18n.js'),env);
  const ui=vm.runInContext('VprokUI',env);
  for(const lang of ['en','ru']){
    ui.set(lang);
    for(const key of keys)assert(ui.t(key),key);
    const messages=JSON.parse(read('_locales/'+lang+'/messages.json'));
    assert.equal(messages.title.message,ui.t('brand'));
    assert(messages.description.message.length<=132);
  }
});

test('declining the host prompt keeps one-time access available without any automatic injection',async()=>{
  const {elements,chrome,calls}=await popup('hls.js');
  let prompt;
  chrome.permissions={request:async options=>{prompt=options;return false}};
  const pending=elements['#always'].onclick();
  assert.equal(prompt.origins.join(),'https://another.example/*');
  await pending;
  assert.equal(calls.length,0);
  assert.match(elements['#hint'].textContent,/Доступ не выдан/);
  assert.equal(elements['#connect'].disabled,false);
  await elements['#connect'].onclick();
  assert.equal(calls.length,3);
});

test('granting automatic access keeps the choice on this host and connects immediately',async()=>{
  const {elements,chrome,calls}=await popup('hls.js');
  const messages=[];
  chrome.permissions={request:async()=>true};
  chrome.runtime.sendMessage=async message=>{messages.push(message);return true};
  await elements['#always'].onclick();
  assert.equal(calls.length,3);
  assert.equal(messages[0].origin,'https://another.example');
  assert.equal(messages[0].action,'on');
  assert.equal(elements['#disconnect'].hidden,false);
  assert.equal(elements['#always'].hidden,true);
  await elements['#disconnect'].onclick();
  assert.equal(messages[1].action,'off');
  assert.equal(elements['#always'].hidden,false);
});

test('the popup shows a shared limit, avoids impossible estimates and explains a zero allocation',async()=>{
  const {elements,buttons}=await popup('hls.js',null,{budget:0,state:'full',bytes:0,density:150000});
  await elements['#connect'].onclick();
  await buttons[3].onclick();await flush();
  assert.match(elements['#eta'].textContent,/общим лимитом/);
  assert.equal(elements['#used'].textContent,'Нет места');
  assert.equal(elements['#hint'].textContent,'');
});

test('opening the popup probes only top-level metadata and strips URLs, tokens, tiny and hidden frames',async()=>{
  const {scans,calls}=await popup('hls.js');
  assert.equal(scans.length,1);assert.equal(scans[0].target.frameIds.join(),'0');
  assert.equal(calls.length,0);
  const origin='https://another.example';
  const frame=(src,change={})=>({src,allowFullscreen:true,hasAttribute:()=>false,
    getBoundingClientRect:()=>({width:640,height:360,right:700,left:60,bottom:450,top:90}),...change});
  const list=[frame('https://player.example/watch?token=secret'),frame('https://player.example/other'),
    frame('https://hidden.example',{opacity:'0'}),frame('https://tiny.example',{getBoundingClientRect:()=>({width:4,height:1})}),
    frame('http://unsafe.example'),frame(origin),frame('https://*.example'),
    frame('https://user:pass@user.example'),frame('https://opaque.example',{hasAttribute:k=>k==='sandbox',sandbox:{contains:()=>false}})];
  const win={};
  const result=vm.runInNewContext('('+scans[0].func+')(origin)',{
    URL,origin,location:{origin},window:win,top:win,innerWidth:1024,innerHeight:768,
    getComputedStyle:f=>({visibility:'visible',opacity:f.opacity||'1'}),
    document:{querySelectorAll:q=>q.startsWith('iframe')?list:[]}
  });
  assert.deepEqual(JSON.parse(JSON.stringify(result)),{direct:false,frames:['https://player.example']});
});

test('embedded player asks only for the displayed two hosts and injects into approved documents',async()=>{
  const frame='https://player.example:4433';
  const ui=await popup('Kodik',({func,args:[site,selected]})=>{
    assert.equal(selected,frame);
    const check=(origin,parents,width=600)=>vm.runInNewContext('('+func+')(site,selected)',{
      origin,site,selected,location:{origin,ancestorOrigins:parents},window:{innerWidth:width,innerHeight:400},top:{}
    });
    return [true,check(frame,[site]),check(frame,[site,site]),check('null',[site]),
      check(frame,['https://unrelated.example']),check('https://other.example',[site]),check(frame,[site],0)]
      .map((result,frameId)=>({result,frameId,documentId:'doc'+frameId}));
  },{},{direct:false,frames:[frame]});
  const {elements,chrome,calls}=ui;
  assert.equal(elements['#state'].textContent,'Нужен доступ');
  assert.equal(elements['#playerHost'].textContent,'player.example:4433');
  assert.equal(elements['#connect'].textContent,'Подключить плеер');
  assert.equal(elements['#hint'].textContent,'');
  let grant,registration;
  chrome.permissions={request:async o=>{grant=o.origins.join();return true}};
  chrome.runtime.sendMessage=async m=>{registration=m;return true};
  const click=elements['#connect'].onclick();
  assert.equal(grant,'https://another.example/*,https://player.example/*');
  await click;
  assert.equal(registration.frame,frame);
  assert.equal(registration.origin,'https://another.example');
  assert.equal(registration.action,'on');
  assert.deepEqual(calls.slice(1).map(c=>c.target.documentIds[0]).sort(),['doc0','doc0','doc1','doc1']);
  assert.equal(elements['#engine'].textContent,'Kodik');
  assert.equal(elements['#playerHost'].hidden,true);
  await elements['#linked'].child.onclick();
  assert.equal(registration.action,'forget');
});

test('declining an embed, choosing another origin, and incognito never implicitly expand access',async()=>{
  const discovery={direct:false,frames:['https://one.example','https://two.example']};
  const {elements,calls,chrome}=await popup('HTML5',null,{},discovery);
  assert.equal(elements['#playerChoice'].hidden,false);
  elements['#playerChoice'].value=discovery.frames[1];
  elements['#playerChoice'].onchange();
  let prompt;
  chrome.permissions={request:async o=>{prompt=o.origins.join();return false}};
  await elements['#connect'].onclick();
  assert.equal(prompt,'https://another.example/*,https://two.example/*');
  assert.equal(calls.length,0);
  assert.match(elements['#hint'].textContent,/Доступ не выдан/);
  const hidden=await popup('HTML5',null,{},discovery,true);
  assert.equal(hidden.scans.length,0);
  assert.equal(hidden.elements['#connect'].textContent,'Подключить один раз');
  assert.equal(hidden.elements['#always'].hidden,true);
});
test('there is one primary home action and no persistent connection banner',()=>{
  const markup=read('popup.html'),home=markup.split('</main>')[0];
  assert(!/id="(automatic|disconnect|always)"/.test(home));
  assert(markup.includes('id="disconnect"') && markup.includes('id="always"'));
  assert(!read('i18n.js').includes('Автоподключение включено'));
});
