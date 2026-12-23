// Isolated world. Only this side can read the user's per-site preferences.
(() => {
  const parents = location.ancestorOrigins;
  const origin = parents[parents.length - 1] || location.origin;
  if (globalThis.vprokEmbedOrigin && (parents.length!==1 || parents[0]!==globalThis.vprokEmbedOrigin)) return;
  const session = globalThis.vprokSession;
  if (!origin?.startsWith('https://') || (session ? !session.enter('monitor') : globalThis.vprokMonitor)) return;
  globalThis.vprokMonitor = true;
  const kodik = location.hostname === 'kodikplayer.com';
  const instance = crypto.randomUUID();
  let elected:boolean, documentId:string, budget:number;
  const rank = VprokPrefs.election((enabled,id,share,disconnected)=>{
    budget=share;
    documentId=id;
    elected=enabled;
    if (!disconnected) update();
  },session?.signal);
  let settings = VprokSettings.defaults, report:BufferReport = {actual:-1}, timer:number, held:boolean, initialized = false;
  let selected:HTMLVideoElement, announced = false, cached = false, hit = false;
  let diskActive=false, failed=false;

  document.addEventListener('vprok:result', ({ detail }) => {
    if (typeof detail !== 'string' || detail.length > 512) return;
    try {
      const r = JSON.parse(detail);
      if (held === undefined && typeof r.held === 'boolean') held = r.held;
      if (Number.isFinite(r.actual)) report = {
        actual: r.actual, state: typeof r.state === 'string' ? r.state : 'wait',
        engine: ['Kodik','Flowplayer','hls.js','DPlayer','Artplayer','Clappr','Vidstack','hls-video','Shaka','dash.js','MP4','M4V','WebM','Ogg','HTML5'].includes(r.engine) ? r.engine : 'HTML5',
        bufferOnly: r.bufferOnly === true,
        restriction: ['audio','format','source'].includes(r.restriction) ? r.restriction : undefined,
        rate: Number.isFinite(r.rate) && r.rate>0 ? r.rate : 0,
        density: Number.isFinite(r.density) && r.density>0 ? r.density : 0,
        reason: ['live','protected','embedded','unknown'].includes(r.reason) ? r.reason : undefined,
        behind: Number.isFinite(r.behind) && r.behind>0 ? r.behind : 0,
        reclaimable: Number.isFinite(r.reclaimable) && r.reclaimable>0 ? Math.min(r.reclaimable,r.bytes) : 0,
        extra: Number.isFinite(r.extra) ? r.extra : 0,
        bytes: Number.isFinite(r.bytes) ? r.bytes : 0,
        diskBytes: Number.isFinite(r.diskBytes) && r.diskBytes>0 ? r.diskBytes : 0,
        diskFailed: r.diskFailed===true,
        hits: Number.isFinite(r.hits) ? r.hits : 0
      };
    } catch {}
  },{signal:session?.signal});
  session?.signal.addEventListener('abort',()=>clearInterval(timer));

  // Search only open media components, never walk every element on the page.
  function findVideos() {
    const videos = Array.from(document.querySelectorAll('video'));
    if (kodik) return videos;
    const hosts='media-player,media-provider,media-controller,hls-video,mux-player,mux-video,video-js';
    function collect(root:ParentNode, depth:number) {
      if (depth > 4) return;
      for (const el of root.querySelectorAll(hosts)) {
        const inner=el.shadowRoot;
        if (!inner) continue;
        videos.push(...inner.querySelectorAll('video'));
        collect(inner,depth+1);
      }
    }
    collect(document,0);
    return videos;
  }

  function update() {
    if (!initialized || session && !session.current()) return;
    const videos = findVideos();
    const video = kodik ? document.querySelector<HTMLVideoElement>('video.fp-engine.hlsjs-engine') :
      videos.filter(v => v.getClientRects().length && !v.ended && !v.error)
        .sort((a,b) => Number(a.paused) - Number(b.paused) ||
          b.clientWidth*b.clientHeight - a.clientWidth*a.clientHeight ||
          // Equal-size players must not lose the active queue when paused.
          Number(b === selected) - Number(a === selected))[0];
    if (selected !== video) {
      selected = video;
      announced = cached = hit = false;
      diskActive=failed=false;
    }
    const visible = video && video.getClientRects().length && window.innerWidth !== 0;
    const area = Math.min(1e8, (video?.clientWidth || 1)*(video?.clientHeight || 1));
    const continuous = settings.target===-1 && !report.bufferOnly &&
      !['HTML5','Shaka','dash.js','MP4','M4V','WebM','Ogg'].includes(report.engine);
    rank(visible && settings.target ? (video.paused ? 1 : 2)*1e8 + area : 0, {
      limit:continuous ? settings.limitMiB : 0,
      hybrid:settings.hybrid,
      reclaimable:Math.floor((report.reclaimable||0)/1048576),
      used:Math.ceil(Math.max(0,report.bytes||0)/1048576),
      foreground:!document.hidden, playing:!!video && !video.paused,
      idle:held===true || report.state==='end' || report.state==='limited'
    });
    // Wait for the first vote without clearing a live cache during an update.
    if (visible && settings.target && elected === undefined) return;
    const chosen = visible && (!settings.target || elected);
    report = { actual: -1 };
    const detail = JSON.stringify({ ...settings, target: chosen ? settings.target : 0,
      held, budget, index: chosen ? videos.indexOf(video) : -1 });
    const destination = chosen && !kodik && video.localName === 'video' ? video : document;
    destination.dispatchEvent(new CustomEvent('vprok:apply', {detail,bubbles:true,composed:true}));
    if (!chosen) return;
    if (!announced && report.engine) {
      console.info('[Впрок ' + (session?.version || '') + '] ' + report.engine + ' · ' + (settings.target ? 'подключён' : 'наблюдение'));
      announced = true;
    }
    if (!cached && report.bytes > 0) {
      cached = true;
      console.info('[Впрок] Первый фрагмент в кеше');
    }
    if (!hit && report.hits > 0) {
      hit = true;
      console.info('[Впрок] Плеер получил фрагмент из кеша');
    }
    if(!diskActive && report.diskBytes>0){
      diskActive=true;
      console.info('[Впрок] Первый фрагмент на диске');
    }
    if(!failed && report.diskFailed){
      failed=true;
      console.info('[Впрок] Диск недоступен, подкачка в памяти');
    }
    return video;
  }

  function ahead(video:HTMLVideoElement) {
    const time = video.currentTime;
    const ranges = video.buffered;
    for (let i = 0; i < ranges.length; i++) {
      const start = time <= 0.1 && video.readyState >= 2 ? 0.1 : time;
      if (ranges.start(i) <= start && time <= ranges.end(i)) return ranges.end(i) - time;
    }
    return 0;
  }

  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (session?.signal.aborted) return;
    if (msg?.type==='vprokBusy' && sender?.id===chrome.runtime.id) {
      // Silent idle frames must not race a playing iframe to answer the tab.
      const retained=report.bytes>0 || report.state==='fetch' || (msg.temporary && settings.target!==0);
      if (findVideos().some(v=>!v.ended && !v.error &&
          ((v===selected && retained) || (!v.paused && v.getClientRects().length)))) reply(true);
      return;
    }
    if (msg?.type==='vprokDisconnect' && sender?.id===chrome.runtime.id) {
      if ((msg.hostname || msg.parent) && chrome.extension?.inIncognitoContext) return;
      if (msg.hostname && new URL(origin).hostname!==msg.hostname) return;
      if (msg.parent && (origin!==msg.parent || location.origin!==msg.frame)) return;
      revision++;
      select({});
      session?.stop();
      reply(true);
      return;
    }
    if (msg?.type === 'vprokAttached') {
      initialSettings.then(()=>reply(session?.version),()=>reply(null));
      return true;
    }
    if (!['readBuffer','holdBuffer'].includes(msg?.type)) return;
    if (msg.type === 'holdBuffer') {
      if (msg.instance !== instance || !elected || !selected?.getClientRects().length || window.innerWidth === 0 || settings.target !== -1) return;
      held = msg.held === true;
    }
    const video = update();
    if (!video) return;
    const remaining = video.duration - video.currentTime;
    reply({ ...report, budget, instance, documentId, held, paused: video.paused, ahead: ahead(video),
      remaining: Number.isFinite(remaining) ? Math.max(0, remaining) : null });
  });

  function select(next:Partial<BufferSettings>) {
    if (session?.signal.aborted) return;
    initialized = true;
    settings = VprokSettings.normalize(next);
    settings.hybrid=next.hybrid===true && !chrome.extension?.inIncognitoContext;
    if (settings.target !== -1) held = false;
    clearInterval(timer);
    if (settings.target || selected) update();
    if (settings.target) timer = setInterval(update, 1000);
  }

  let revision=0;
  async function refreshSettings() {
    const n=++revision;
    const prefs=await VprokPrefs.read('buffer',origin);
    if (revision===n) select(prefs);
  }
  document.addEventListener('visibilitychange',()=>{if(settings.target) update();},{signal:session?.signal});
  const initialSettings=refreshSettings();
  VprokPrefs.listen(msg=>{ if(!session?.signal.aborted && msg.buffer) refreshSettings(); });
})();
