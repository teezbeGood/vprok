// Shared by the popup and the local privacy page. The private tab never writes
// appearance choices into persistent storage.
VprokUI.ready = (async () => {
  const $ = (id:string)=>document.getElementById(id) as HTMLSelectElement;
  const panel=globalThis.vprokPanel;
  const {t}=VprokUI;
  const popup=!!$('home');
  const media=matchMedia('(prefers-color-scheme: dark)');
  const [tab]=popup ? await chrome.tabs.query({active:true,currentWindow:true}) : [];
  const privateTab=tab?.incognito || chrome.extension?.inIncognitoContext;
  const key='appearance:'+tab?.id;
  const prefs=await chrome.storage.local.get(['language','theme']);
  if(privateTab && popup) Object.assign(prefs,(await chrome.storage.session.get(key))[key]);
  function theme(){
    document.documentElement.dataset.theme=['dark','light'].includes(prefs.theme) ?
      prefs.theme : media.matches?'dark':'light';
  }
  theme();
  media.addEventListener('change',theme);
  function translate(){
    VprokUI.set(prefs.language);
    document.documentElement.lang=VprokUI.language;
    document.title=t('brand')+(popup?'':' · '+t('privacy'));
    for(const el of document.querySelectorAll<HTMLElement>('[data-t]')) el.textContent=t(el.dataset.t);
    for(const el of document.querySelectorAll<HTMLElement>('[data-tip]')){
      el.title=t(el.dataset.tip);
      el.setAttribute('aria-label',el.title);
    }
  }
  if(!popup){
    translate();
    $('language').value=VprokUI.language;
    $('language').onchange=e=>{prefs.language=(e.target as HTMLSelectElement).value;translate()};
    return;
  }
  let current='home';
  function show(name:string){
    current=name;
    for(const id of ['home','settings',...(panel?[panel.id]:[])]) if($(id)) $(id).hidden=id!==name;
    $('logo').toggleAttribute('hidden',name!=='home');
    $('back').hidden=name==='home';
    $('openSettings').hidden=name==='settings';
    if(panel) $(panel.button).hidden=privateTab || name===panel.id;
    $('heading').textContent=t(name==='home'?'brand':name==='settings'?'settings':panel?.title);
    window.scrollTo(0,0);
  }
  VprokUI.listen(()=>show(current));
  translate();
  let previous:HTMLElement;
  function open(name:string,trigger?:EventTarget){
    if(current==='home') previous=trigger as HTMLElement;
    show(name);
    if(name==='home') previous?.focus();
    else $('back').focus();
  }
  $('back').onclick=()=>open('home');
  $('openSettings').onclick=e=>open('settings',e.currentTarget);
  if(panel) $(panel.button).onclick=e=>open(panel.id,e.currentTarget);
  $('usage').onclick=e=>{open('settings',e.currentTarget);$('limit').focus()};
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape' && current!=='home' && !e.defaultPrevented){
      e.preventDefault();
      open('home');
    }
  });
  for(const id of ['theme','language']){
    const select=$(id);
    select.value=prefs[id]||'auto';
    select.onchange=async()=>{
      const value=select.value;
      try{
        if(privateTab) await chrome.storage.session.set({[key]:{...prefs,[id]:value}});
        else await chrome.storage.local.set({[id]:value});
        prefs[id]=value;
        $('notice').hidden=true;
        if(id==='theme')theme();
        else translate();
      }catch{
        select.value=prefs[id]||'auto';
        $('notice').textContent=t('saveFailed');
        $('notice').hidden=false;
      }
    };
  }
})();
