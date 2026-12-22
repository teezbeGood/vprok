import type {Fragment, HlsInstance, Transfer} from '../adapters/types';
import { detect, progressive, tune, read } from '../adapters/media';
import { discard, transfer } from './spill';
// MAIN world. No privileged requests, extension APIs or global network hooks.
(() => {
  const marker = Symbol.for('vprok.player');
  if (Reflect.get(window,marker)) return;
  Reflect.set(window,marker,true);
  const MiB = 1024 * 1024;
  const MAX_FRAGMENT = 16 * 1024 * 1024;
  const HOT = 64 * MiB;
  let nextId=0;
  let active: {
    video:HTMLVideoElement; hls?:HlsInstance; player?:object;
    set(mode:Mode,limit:number,held:boolean,hybrid?:boolean):BufferReport;
    close():void;
  } | null = null;

  function supported(f:Fragment) {
    return f && f.type === 'main' && Number.isInteger(f.sn) && !f.gap &&
      !f.encrypted && !f.byteRange?.length && f.url?.startsWith('https://');
  }

  // URLs can recur within a playlist. Sequence and URL must match on both sides.
  const segmentKey = (frag:Fragment) => frag.sn + '\n' + frag.url;

  function start(hls:HlsInstance, video:HTMLVideoElement) {
    const config = hls.config;
    const base = config.fLoader || config.loader;
    const original = { fLoader: config.fLoader, maxBufferLength: config.maxBufferLength,
      maxMaxBufferLength: config.maxMaxBufferLength };
    // Map order follows the playlist. Keep the nearest segments when shrinking.
    type Entry={size:number;data?:ArrayBuffer;id?:number;transferMs:number;reading?:Promise<ArrayBuffer>};
    const cache = new Map<string,Entry>();
    let diskBytes=0, hybrid=false, diskFailed=false, warming=false, moving=false;
    let limit = 0, blocked:{key:string; size:number} = null, held = false, refused:string, first = 0, ordered = false;
    const busy = new Set();
    // Recent successful transfers only. Reading the queue size would also count
    // evictions and seeks, and would miss segments already consumed by hls.js.
    const samples:{size:number;ms:number;seconds:number}[] = [];
    let lastSample = 0, restriction:string;
    function metrics() {
      if (state !== 'fetch' || held || performance.now()-lastSample > 15000) {
        samples.length = 0;
        return {};
      }
      if (!samples.length) return {};
      let size=0, ms=0, seconds=0;
      for (const part of samples) {
        size+=part.size;
        ms+=part.ms;
        seconds+=part.seconds;
      }
      return {rate:Math.round(size*1000/ms),
        density:samples.length>=3 && seconds>0 ? size/seconds : 0};
    }
    let bytes = 0, hits = 0, pending:Transfer, playlist:Fragment[], position:number, retryAt = 0, failures = 0;
    let mode = 0, state = 'wait', extra = 0, closed = false;

    function remove(key:string) {
      const entry = cache.get(key);
      if (!entry)return;
      if(entry.id){diskBytes-=entry.size;discard(entry.id);}
      bytes -= entry.size;
      cache.delete(key);
    }
    function readDisk(key:string,entry:Entry){
      return entry.reading??=transfer(entry.id).then(({ok,data})=>{
        if(cache.get(key)!==entry)throw Error('Expired');
        if(!ok || data?.byteLength!==entry.size || Object.prototype.toString.call(data)!=='[object ArrayBuffer]'){
          diskFailed=true;
          remove(key);
          throw Error('Missing fragment');
        }
        entry.reading=null;
        return data instanceof ArrayBuffer?data:ArrayBuffer.prototype.slice.call(data,0);
      });
    }
    // When switching a populated RAM queue to Auto, keep every block readable
    // until its write succeeds. Move the far end first, one block at a time.
    async function moveTail(){
      if(moving || bytes-diskBytes<=HOT)return;
      moving=true;
      try{
        for(const [key,entry] of Array.from(cache).reverse()){
          if(!hybrid || diskFailed || bytes-diskBytes<=HOT || closed)break;
          if(entry.id || cache.get(key)!==entry)continue;
          const id=++nextId;
          const reply=await transfer(id,entry.data);
          if(!hybrid || cache.get(key)!==entry || !reply.ok){
            discard(id);
            if(hybrid && cache.get(key)===entry)diskFailed=true;
            break;
          }
          entry.id=id;
          entry.data=undefined;
          diskBytes+=entry.size;
        }
      }finally{moving=false;}
    }
    // Move the nearest disk block into a free RAM slot before hls.js needs it.
    // A seek straight into the cold tail also works while a promotion is pending.
    function warm(){
      if(warming || !diskBytes || closed)return;
      for(const [key,entry] of cache){
        if(!entry.id)continue;
        if(bytes-diskBytes+entry.size>HOT)return;
        warming=true;
        readDisk(key,entry).then(data=>{
          if(cache.get(key)!==entry || bytes-diskBytes+entry.size>HOT)return;
          entry.data=data;
          discard(entry.id);
          entry.id=undefined;
          diskBytes-=entry.size;
        }).catch(()=>{}).finally(()=>{
          warming=false;
          if(!diskFailed)warm();
        });
        return;
      }
    }
    function cancel() {
      pending?.controller.abort();
      pending = null;
    }
    function resize(nextLimit:number) {
      limit = nextLimit;
      if (bytes <= limit) return;
      cancel();
      for (const [key, entry] of Array.from(cache).reverse()) {
        blocked = { key, size: entry.size };
        remove(key);
        if (bytes <= limit) break;
      }
    }
    function reset() {
      cancel();
      if(diskBytes)discard();
      diskBytes=0;
      diskFailed=false;
      cache.clear();
      samples.length = 0;
      blocked = null;
      bytes = hits = extra = failures = retryAt = first = 0;
      playlist = position = refused = null;
    }

    // Preserve the site's loader on every miss, error, seek, and non-main request.
    function makeLoader() {
      return class FragmentLoader extends base {
        load(context:{url:string;part?:unknown;responseType:string;rangeEnd?:number;frag:Fragment},
             options:{timeout?:number}, callbacks:Record<string,(...args:unknown[])=>void>) {
          const url = context.url;
          const eligible = this.stats?.loading && !closed && mode === -1 && !context.part &&
            context.responseType === 'arraybuffer' && !context.rangeEnd &&
            supported(context.frag) && context.frag.url === url;
          if (!eligible) return super.load(context, options, callbacks);

          const key = segmentKey(context.frag);
          const native = () => {
            this.waiting = null;
            busy.add(this);
            if (pending?.key === key || ahead() < 15) cancel();
            const wrapped = { ...callbacks };
            for (const key of ['onSuccess','onError','onAbort','onTimeout']) {
              wrapped[key] = (...args:unknown[]) => {
                busy.delete(this);
                return callbacks[key]?.(...args);
              };
            }
            return super.load(context, options, wrapped);
          };
          const incoming = pending?.key === key ? pending : null;
          if (!cache.has(key) && !incoming) return native();
          const start = performance.now();
          this.waiting = { context, callbacks };
          // Reuse a segment already in transit. Bound the wait if the network stalls.
          let waitTimer:number, transferMs:number;
          const ready = incoming ? Promise.race([
            incoming.done, new Promise(resolve => {
              waitTimer = setTimeout(resolve, Math.min(8000, options.timeout || 8000));
            })
          ]) : Promise.resolve();
          ready.then(() => {
            clearTimeout(waitTimer);
            if (!this.waiting) return;
            const entry = cache.get(key);
            if (!entry) { native(); return; }
            transferMs = entry.transferMs;
            // A loader may transfer and detach the result. Keep the cached bytes intact.
            return entry.data ? entry.data.slice(0) : readDisk(key,entry).then(data=>data.slice(0));
          }).then(data => {
            if (!this.waiting || !data) return;
            this.waiting = null;
            const stats = this.stats;
            // Do not make adaptive quality mistake RAM speed for network bandwidth.
            stats.loading.end = performance.now();
            stats.loading.start = stats.loading.first = Math.min(start, stats.loading.end - transferMs);
            stats.loaded = stats.total = data.byteLength;
            stats.bwEstimate = 8000 * stats.total / Math.max(1, stats.loading.end - stats.loading.start);
            hits++;
            callbacks.onProgress?.(stats, context, data, null);
            if (!this.cancelled) callbacks.onSuccess({ url, data, code: 200 }, stats, context, null);
          }, () => { if (this.waiting) native(); });
        }
        abort() {
          this.cancelled = true;
          busy.delete(this);
          if (!this.waiting) return super.abort();
          const { context, callbacks } = this.waiting;
          this.waiting = null;
          this.stats.aborted = true;
          callbacks.onAbort?.(this.stats, context, null);
        }
        destroy() {
          this.cancelled = true;
          this.waiting = null;
          busy.delete(this);
          super.destroy();
        }
      };
    }

    function ahead() {
      const ranges = video.buffered, t = video.currentTime;
      for (let i=0; i<ranges.length; i++) {
        // An HLS stream can start one or two frames after zero on initial pause.
        const start = t <= 0.1 && video.readyState >= 2 ? 0.1 : t;
        if (ranges.start(i) <= start && t <= ranges.end(i)) return ranges.end(i) - t;
      }
      return 0;
    }

    // Reject oversized responses even when a CDN omits Content-Length.
    async function readFragment(response:Response):Promise<ArrayBuffer> {
      if (!response.body?.getReader) throw new Error('unsupported');
      const reader = response.body.getReader();
      const parts:Uint8Array[] = [];
      let length = 0;
      try {
        while (true) {
          const {value, done} = await reader.read();
          if (done) {
            if (parts.length === 1 && parts[0].byteOffset === 0 &&
                parts[0].buffer.byteLength === length) return parts[0].buffer as ArrayBuffer;
            const data = new Uint8Array(length);
            let offset = 0;
            for (const part of parts) { data.set(part,offset); offset += part.byteLength; }
            return data.buffer;
          }
          length += value.byteLength;
          if (length > MAX_FRAGMENT) {
            await reader.cancel();
            throw new Error('size');
          }
          parts.push(value);
        }
      } finally { reader.releaseLock(); }
    }

    async function fetchOne(job:Transfer) {
      const {url, key, controller} = job;
      const started = performance.now();
      const timeout = setTimeout(() => controller.abort(), 60000);
      try {
        const response = await fetch(url, { signal: controller.signal, priority: 'low',
          credentials: 'same-origin', mode: 'cors', cache: 'no-store' });
        if (response.status !== 200 || /^(text\/|application\/(json|xml|.*mpegurl))/i.test(
          response.headers.get('content-type') || '') ||
          Number(response.headers.get('content-length')) > MAX_FRAGMENT) {
          controller.abort();
          if (response.status === 408 || response.status === 429 || response.status >= 500)
            throw new Error('temporary');
          throw new Error('unsupported');
        }
        const data = await readFragment(response);
        const size = data.byteLength;
        if (pending !== job) return;
        if (!size || size > MAX_FRAGMENT) throw new Error('size');
        if (bytes + size <= limit) {
          const now = performance.now();
          const transferMs = Math.max(1,now-started);
          let id:number;
          if(hybrid && !diskFailed && (diskBytes || bytes+size>HOT)){
            id=++nextId;
            const result=await transfer(id,data);
            if(pending!==job || bytes+size>limit){
              discard(id);
              return;
            }
            if(!result.ok){
              discard(id);
              diskFailed=true;
              id=undefined;
            }
          }
          if(hybrid && diskFailed && !id && bytes-diskBytes+size>HOT){
            blocked={key,size};
            state='full';
            return;
          }
          if (now-lastSample > 15000) samples.length=0;
          samples.push({size,ms:transferMs,seconds:job.duration});
          if (samples.length>6) samples.shift();
          lastSample=now;
          cache.set(key, id ? {id,size,transferMs} : {data,size,transferMs});
          if(id)diskBytes+=size;
          bytes += size;
        } else {
          // Remember the exact requirement, so polling a full cache costs no traffic.
          blocked = { key, size };
          state = 'full';
        }
        failures = retryAt = 0;
      } catch (error) {
        if (pending !== job) return;
        if (error.message === 'size' || error.message === 'unsupported') {
          refused = key;
          state = 'limited';
          return;
        }
        if (++failures >= 5) { refused = key; state = 'limited'; return; }
        retryAt = Date.now() + Math.min(60000, 3000 * 2 ** (failures-1));
        state = 'retry';
      } finally {
        clearTimeout(timeout);
        if (pending === job) {
          pending = null;
          if (!closed && state === 'fetch') step();
        }
      }
    }

    function plan() {
      extra = 0;
      restriction = undefined;
      if (closed || mode !== -1 || hls.media !== video || video.ended || video.seeking || !video.isConnected) {
        cancel();
        return 'wait';
      }
      const details = hls.latestLevelDetails || hls.levels?.[hls.loadLevel]?.details;
      const fragments = details?.fragments;
      if (!fragments?.length) { cancel(); return 'wait'; }
      // A forward seek (including skipping the opening) can still use the cached tail.
      if (playlist !== fragments || position > video.currentTime + 1) {
        reset();
        playlist = fragments;
        let last = -Infinity;
        ordered = fragments.every(f => {
          if (!f) return true;
          if (!Number.isSafeInteger(f.sn) || f.sn <= last) return false;
          last = f.sn;
          return true;
        });
      }
      position = video.currentTime;
      if (hls.audioTracks?.some(track => track.url)) {
        restriction='audio';
        cancel();
        return 'limited';
      }
      if (!ordered || details.live || video.mediaKeys ||
          config.fLoader !== Loader || !Loader || config.xhrSetup || config.fetchSetup) {
        cancel();
        return 'limited';
      }
      const buffered = ahead();
      const edge = video.currentTime + buffered;
      let cursor = edge, next, key;
      // Advance past consumed segments just once. A buffer flush can move the edge back.
      const prev = fragments[first-1];
      if (prev && prev.start + prev.duration > edge + 0.15) first = 0;
      for (let i=first; i<fragments.length; i++) {
        const frag = fragments[i];
        if (!frag) continue;
        const end = frag.start + frag.duration;
        if (end <= edge + 0.15) {
          if (cache.size) remove(segmentKey(frag));
          first = i + 1;
          continue;
        }
        if (!supported(frag)) { restriction='format'; cancel(); return 'limited'; }
        if (frag.start > cursor + 0.4) { cancel(); return 'gap'; }
        key = segmentKey(frag);
        if (!cache.has(key)) { next = frag; break; }
        cursor = end;
        extra = Math.max(0, cursor - edge);
      }
      if(hybrid && !diskFailed && bytes-diskBytes>HOT)void moveTail();
      warm();
      if (!next) { cancel(); return 'end'; }
      // Keep the loader attached: existing fragments remain playable on hold.
      if (held || window.navigator?.onLine === false || window.navigator?.connection?.saveData) {
        cancel();
        return held ? 'held' : window.navigator.onLine === false ? 'offline' : 'saveData';
      }
      if (pending && pending.key !== key) cancel();
      if (refused === key) { restriction='source'; return 'limited'; }
      const threshold = video.paused ? 0.25 : 12;
      if (buffered < threshold || busy.size || hls.inFlightFragments?.main?.state === 'FRAG_LOADING') {
        if (buffered < threshold) cancel();
        return 'wait';
      }
      if (blocked?.key !== key) blocked = null;
      const needed=blocked?.size ?? 1;
      if (bytes+needed>limit || (hybrid && diskFailed && bytes-diskBytes+needed>HOT)) return 'full';
      blocked = null;
      if (Date.now() < retryAt) return 'retry';
      if (!pending) {
        const job:Transfer = pending = { url: next.url, duration:next.duration, key, controller: new AbortController() };
        job.done = fetchOne(job);
      }
      return 'fetch';
    }

    function step() {
      try { state = plan(); } catch { cancel(); state = 'limited'; }
    }

    function onSeek() { cancel(); }
    video.addEventListener('seeking', onSeek);
    // Older hls.js loaders (including Clappr 0.3) lack stats.loading.
    // They cannot serve cached fragments, so leave all network traffic to them.
    const legacy = /^0\./.test(read(()=>(hls.constructor as {version?:string}).version));
    const Loader = !legacy && typeof base === 'function' && base.prototype ? makeLoader() : null;
    return {
      hls, video,
      set(value:Mode, limitMiB:number, pause:boolean, useDisk=false) {
        if (typeof pause === 'boolean') held = pause;
        if(hybrid!==useDisk){
          cancel();
          hybrid=useDisk;
          diskFailed=false;
          if(!hybrid && diskBytes){
            discard();
            for(const [key,entry] of cache)if(entry.id)cache.delete(key);
            bytes-=diskBytes;
            diskBytes=0;
          }
        }
        if (value !== mode) {
          reset();
          mode = value;
          // Continuous mode keeps a modest playback buffer and queues the rest separately.
          const target = mode === -1 ? 120 : mode;
          config.maxBufferLength = Math.max(original.maxBufferLength, target);
          config.maxMaxBufferLength = Math.max(original.maxMaxBufferLength, target);
          config.fLoader = mode === -1 && Loader ? Loader : original.fLoader;
        }
        if (mode === -1 && Loader) {
          if (limit !== limitMiB * MiB) resize(limitMiB * MiB);
          step();
        }
        return { actual: Math.min(config.maxBufferLength, config.maxMaxBufferLength),
          state: !Loader && mode === -1 ? 'limited' : state, extra, bytes, diskBytes, diskFailed,
          hits, held, bufferOnly: !Loader, restriction, ...metrics() };
      },
      close() {
        closed = true;
        video.removeEventListener('seeking', onSeek);
        reset();
        if (config.fLoader === Loader) config.fLoader = original.fLoader;
        const target = mode === -1 ? 120 : mode;
        for (const key of ['maxBufferLength','maxMaxBufferLength'] as const) {
          if (config[key] === Math.max(original[key],target)) config[key] = original[key];
        }
      }
    };
  }

  function stop() {
    const old = active;
    active = null;
    try { old?.close(); } catch { /* The site may already have disposed its player. */ }
  }
  window.addEventListener('pagehide', stop);
  document.addEventListener('vprok:apply', event => {
    if (typeof event.detail !== 'string' || event.detail.length > 128) return;
    let settings;
    try { settings = JSON.parse(event.detail); } catch { return; }
    const { target: mode, limitMiB } = settings ?? {};
    // Validate the event again in the untrusted page world.
    if (![256, 512, 1024, 2048, 4096].includes(limitMiB)) return;
    if (![-1, 0, 120, 300].includes(mode)) return;
    let result:BufferReport = { actual: mode ? -1 : 0 };
    try {
      // composedPath identifies the exact video even inside open shadow roots.
      // Keep the index path for existing monitors during a live update.
      const source = event.composedPath?.()[0] as HTMLVideoElement;
      const video = source?.localName === 'video' ? source : document.querySelectorAll('video')[settings.index];
      const {hls, engine, api, native, reason} = video ? detect(video) : {};
      if (active && (!mode || active.hls !== hls || active.video !== video ||
          active.player !== api?.player || (!hls && !api && !native) || video.mediaKeys)) stop();
      if (mode && video && !video.mediaKeys) {
        if (hls) active ||= start(hls, video);
        else if (api) active ||= tune(api, video);
        else if (native) active ||= progressive(video);
        const cap = Number.isInteger(settings.budget) ?
          Math.min(limitMiB,Math.max(0,settings.budget)) : limitMiB;
        if (active) result = active.set(mode, cap, settings.held, settings.hybrid===true);
      }
      result.engine = engine;
      result.reason = reason;
      if (reason === 'live' || reason === 'protected') result.state = 'limited';
    } catch { stop(); }
    document.dispatchEvent(new CustomEvent('vprok:result', { detail: JSON.stringify(result) }));
  });
})();
