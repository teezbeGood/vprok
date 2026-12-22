import type {BufferAPI, Detection, HlsInstance} from './types';

// The page can expose a player as a lexical binding or a window property.
// Treat integration objects as dynamic until the API and media identity match.
type Wrapper = Record<string,any>;
declare const player:Wrapper, dp:Wrapper, art:Wrapper, clappr:Wrapper;
declare const hls:HlsInstance, hlsInstance:HlsInstance;
const page=window as Window & Partial<Record<'player'|'dp'|'art'|'clappr'|'hls'|'hlsInstance'|'hlsjs'|'dashPlayer'|'shakaPlayer',Wrapper>>;
// Shaka and dash.js own their download schedulers. Use only their documented
// buffer settings on the matching on-demand instance. No extra network client.
function bufferApi(player:Wrapper, video:HTMLVideoElement):BufferAPI | undefined {
  try {
    if (typeof player?.configure === 'function' && player.getMediaElement?.() === video &&
        player.isLive?.() === false && !player.drmInfo?.()) {
      const read = () => ({bufferingGoal:player.getConfiguration().streaming.bufferingGoal});
      if (!Number.isFinite(read().bufferingGoal)) return;
      return {engine:'Shaka', player, read, write:streaming => player.configure({streaming})};
    }
    if (typeof player?.updateSettings === 'function' && player.getVideoElement?.() === video &&
        player.isDynamic?.() === false) {
      const keys = ['bufferTimeDefault','bufferTimeAtTopQuality','bufferTimeAtTopQualityLongForm'];
      const read = () => {
        const source = player.getSettings().streaming.buffer;
        return Object.fromEntries(keys.filter(k => Number.isFinite(source[k])).map(k => [k,source[k]]));
      };
      if (!('bufferTimeDefault' in read())) return;
      return {engine:'dash.js', player, read, write:buffer => player.updateSettings({streaming:{buffer}})};
    }
  } catch { /* Player not initialized or version incompatible. */ }
}

function tune(api:BufferAPI, video:HTMLVideoElement) {
  const original = api.read();
  let previous:number, last:Record<string,number> = {};
  return {video, player:api.player,
    set(mode:Mode) {
      const goal = mode === -1 ? 120 : mode;
      if (goal !== previous) {
        last = Object.fromEntries(Object.entries(original).map(([k,n]) => [k, Math.max(n,goal)]));
        api.write(last);
        previous = goal;
      }
      return {actual:Math.min(...Object.values(api.read())), state:'buffer'};
    },
    close() {
      const current = api.read();
      const restore = Object.entries(original).filter(([k]) => current[k] === last[k]);
      if (restore.length) api.write(Object.fromEntries(restore));
    }
  };
}

// Only inspect known references. Site wrappers may throw while loading.
function read<T>(getter:()=>T):T | undefined {
  try { return getter(); } catch { return undefined; }
}

function directFormat(video:HTMLVideoElement) {
  const url = video.currentSrc || video.src || '';
  if (!/^https:\/\//i.test(url)) return;
  const suffix = /\.(mp4|m4v|webm|ogv|ogg)$/i.exec(url.split(/[?#]/,1)[0])?.[1]?.toLowerCase();
  if (suffix) return ({mp4:'MP4',m4v:'M4V',webm:'WebM',ogv:'Ogg',ogg:'Ogg'})[suffix];
  // Some CDNs use extensionless paths. Trust a type hint only for the selected source.
  const sources = Array.from(video.querySelectorAll?.<HTMLSourceElement>('source[type]') || []);
  const type = sources.find(s=>s.src === url)?.type?.split(';')[0].trim().toLowerCase();
  return ({'video/mp4':'MP4','video/webm':'WebM','video/ogg':'Ogg'})[type];
}

function detect(video:HTMLVideoElement & {hls?:HlsInstance;hlsjs?:HlsInstance}):Detection {
  const kodik = location.hostname === 'kodikplayer.com';
  if (video.mediaKeys) return {engine:'HTML5', reason:'protected'};
  if (video.duration === Infinity || video.srcObject) return {engine:'HTML5', reason:'live'};
  const playerApi = read(()=>player) || read(()=>page.player);
  const flow = read(()=>playerApi?.flowApi?.engine?.hlsjs);
  const candidates:[string,Wrapper][] = [[kodik ? 'Kodik' : 'Flowplayer',flow]];
  const players = new Set<Wrapper>();
  if (!kodik) {
    const dpApi = read(()=>dp) || read(()=>page.dp);
    const artApi = read(()=>art) || read(()=>page.art);
    // Custom integrations often create hls.js separately from the UI.
    // Require matching media on both objects before identifying the wrapper.
    const external = read(()=>hlsInstance) || read(()=>page.hlsInstance);
    const host = read(()=>(video.getRootNode?.() as ShadowRoot)?.host as Element & Wrapper);
    const vidstack = read(()=>video.closest?.('media-player')) || read(()=>host?.closest?.('media-player'));
    const provider = read(()=>(vidstack as Wrapper)?.provider?.instance);
    const elementApi = read(()=>host?.matches?.('hls-video') && host.api);
    const clapprApi = read(()=>clappr) || read(()=>page.clappr);
    candidates.push(['Vidstack',provider],['hls-video',elementApi]);
    for (const wrapper of new Set([dpApi, playerApi])) {
      if (!wrapper) continue;
      candidates.push(['DPlayer', read(()=>wrapper.plugins?.hls)]);
      if (read(()=>wrapper.video) === video && (wrapper===dpApi || read(()=>wrapper.template?.video)===video))
        candidates.push(['DPlayer',external]);
      players.add(read(()=>wrapper.plugins?.dash));
      players.add(read(()=>wrapper.plugins?.shaka));
    }
    for (const wrapper of new Set([artApi, playerApi])) {
      if (!wrapper) continue;
      if (read(()=>wrapper.video) === video && (wrapper===artApi || read(()=>wrapper.template?.$video)===video))
        candidates.push(['Artplayer',read(()=>wrapper.hls)],['Artplayer',external]);
    }
    for (const wrapper of new Set([clapprApi, playerApi])) {
      const playback = read(()=>wrapper?.core?.activePlayback);
      if (playback) candidates.push(['Clappr',read(()=>playback.hls)],['Clappr',read(()=>playback._hls)]);
    }
    for (const api of [external,read(()=>video.hls), read(()=>video.hlsjs), read(()=>hls),
      read(()=>page.hls),read(()=>page.hlsjs),read(()=>playerApi?.hls),read(()=>playerApi?.hlsjs)])
      candidates.push(['hls.js',api]);
    for (const api of [provider,playerApi,read(()=>page.shakaPlayer),read(()=>page.dashPlayer)])
      players.add(api);
  }
  for (const [engine,instance] of candidates) {
    if (instance && read(()=>instance.media === video && Number.isFinite(instance.config?.maxBufferLength)
        && Number.isFinite(instance.config.maxMaxBufferLength))) {
      const details=read(()=>instance.latestLevelDetails || instance.levels?.[instance.loadLevel]?.details);
      if (details?.live) return {engine:'HTML5',reason:'live'};
      return {engine,hls:instance as HlsInstance};
    }
  }
  for (const instance of players) {
    if (!instance) continue;
    const api = bufferApi(instance, video);
    if (api) return {engine:api.engine, api};
  }
  const format=directFormat(video);
  if (format) return {engine:format,native:true};
  return {engine:'HTML5',reason:video.currentSrc?.startsWith('blob:')?'embedded':'unknown'};
}
// Native progressive playback has no segment loader. Let the browser reuse
// its own HTTP cache and restore the exact original attribute on disconnect.
function progressive(video:HTMLVideoElement) {
  const original = video.getAttribute('preload');
  video.preload = 'auto';
  return { video, set: () => ({actual:0, state:'native'}),
    close() {
      if (video.getAttribute('preload') !== 'auto') return;
      if (original == null) video.removeAttribute('preload');
      else video.setAttribute('preload',original);
    }
  };
}


export {detect, progressive, tune, read};
