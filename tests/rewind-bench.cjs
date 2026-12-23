// node tests/rewind-bench.cjs dist/<old>.zip dist/<new>.zip ...
// Exercise the shipped player, preference bridge and OPFS worker in a browser.
// Synthetic hls.js interface, real uncached HTTP requests and segment bytes.
const http=require('node:http'),fs=require('node:fs');
const {unzipSync}=require('fflate');
const archives=process.argv.slice(2);
if(!archives.length)throw Error('Pass one or more built Chrome ZIPs');
const builds=archives.map(name=>unzipSync(fs.readFileSync(name)));
const counts=new Map();
function fixture(index){
  const read=key=>Buffer.from(builds[index][key+'.js']).toString();
  const run=crypto.randomUUID();
  counts.set(run,[]);
  const worker='const chrome={runtime:{}};'+read('disk')+`
    const store=VprokDisk({postMessage:m=>postMessage(m)},{enabled:true,budget:256});
    onmessage=({data:m})=>m.disk?store.request(m.disk):postMessage({enabled:true,budget:256});
  `;
  return `<!doctype html><meta charset=utf-8><title>Rewind · ${index}</title>
  <h1>Rewind · ${index} · ${JSON.parse(Buffer.from(builds[index]['manifest.json'])).version}</h1>
  <video hidden></video><button disabled>Run rewind test</button><pre></pre><script>
  const worker=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(worker)}],{type:'text/javascript'})));
  const port={postMessage:m=>worker.postMessage(m),onDisconnect:{addListener(){}},
    onMessage:{addListener:fn=>worker.onmessage=e=>fn(e.data)}};
  const log=text=>document.querySelector('pre').textContent+=text+'\\n';
  const video=document.querySelector('video'),button=document.querySelector('button');
  const local=(url,options)=>fetch('/${run}/'+new URL(url).pathname.slice(1),options);
  const requests=()=>fetch('/${run}/counts').then(r=>r.json());
  const unit=1048576;
  const fragments=Array.from({length:13},(_,sn)=>({type:'main',sn,start:sn*6,duration:6,url:'https://video.invalid/'+sn}));
  let time=1,left=0,right=36,result,reads=0;
  Object.defineProperties(video,{duration:{value:78},currentTime:{get:()=>time},
    buffered:{get:()=>({length:1,start:()=>left,end:()=>right})}});
  class Loader {
    constructor(){this.stats={loading:{}}}
    async load(ctx,opts,cb){
      const response=await local(ctx.url,{cache:'no-store'});
      cb.onSuccess({data:await response.arrayBuffer(),code:response.status});
    }
  }
  const config={maxBufferLength:30,maxMaxBufferLength:60,loader:Loader};
  video.hls={media:video,config,latestLevelDetails:{live:false,fragments}};
  document.addEventListener('vprok:result',e=>result=JSON.parse(e.detail));
  document.addEventListener('vprok:disk',e=>{if(e.detail.op==='get')reads++});
  function poll(target=-1){
    document.dispatchEvent(new CustomEvent('vprok:apply',{detail:JSON.stringify({target,index:0,limitMiB:256,hybrid:true})}));
    return result;
  }
  async function waitFor(done){
    for(let i=0;i<400;i++){
      if(await done())return;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    throw Error('Timeout '+JSON.stringify(result));
  }
  async function seek(position,start,end){
    time=position;left=start;right=end;
    video.dispatchEvent(new Event('seeking'));
    video.dispatchEvent(new Event('seeked'));
    await waitFor(()=>poll().state==='end');
  }
  async function load(sn){
    const frag=fragments[sn];
    const {data}=await new Promise((onSuccess,onError)=>new config.fLoader().load(
      {url:frag.url,frag,responseType:'arraybuffer'},{},{onSuccess,onError}));
    if(data.byteLength!==12*unit || !new Uint8Array(data).every(v=>v===sn))throw Error('Invalid segment '+sn);
    structuredClone(data,{transfer:[data]});
  }
  async function files(dir){
    let size=0;
    for await(const h of dir.values())size+=h.kind==='file'?(await h.getFile()).size:await files(h);
    return size;
  }
  const disk=async()=>files(await navigator.storage.getDirectory());
  button.onclick=async()=>{
    button.disabled=true;
    try{
      await waitFor(()=>poll().state==='end');
      const initial=await requests();
      log('Initial HTTP '+initial.length+' | OPFS '+(await disk())/unit+' MiB');
      await seek(67,66,72);
      log('At 67s | behind '+(result.behind??'-')+'s | ahead '+(right-time+result.extra)+'s');
      await seek(1,0,36);
      const hits=result.hits;
      for(let sn=6;sn<=12;sn++)await load(sn);
      poll();
      const final=await requests();
      log('Rewind HTTP '+final.length+' | repeats '+(final.length-new Set(final).size)+' | hits '+(result.hits-hits)+' | disk reads '+reads);
      log('Verified 7 payloads | server log '+final.join(', '));
      log(initial.length===7 && final.length===7 && result.hits-hits===7 && reads>0 && !result.diskFailed?'PASS':'REPEAT OR MISS');
    }catch(e){log('ERROR '+e)}
    finally{
      poll(0);
      await waitFor(async()=>{
        try{return !(await disk())}
        catch(error){if(error.name!=='NotFoundError')throw error;return false}
      });
      worker.terminate();
      log('Clean | OPFS 0 MiB');
    }
  };
  ((fetch)=>{${read('player')}})(local);
  ((chrome)=>{${read('preferences')}
    VprokPrefs.election(()=>{button.disabled=false})(1,{limit:256,hybrid:true});
  })({runtime:{connect:()=>port}});
  </script>`;
}
const server=http.createServer((req,res)=>{
  const reject=()=>{res.writeHead(404);res.end()};
  if(req.headers.host!=='127.0.0.1:'+server.address().port || req.method!=='GET')return reject();
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; worker-src blob:; connect-src 'self'; frame-ancestors 'none'");
  const [,id,part]=req.url.split('/');
  if(/^\d+$/.test(id) && builds[Number(id)] && !part){
    res.setHeader('Content-Type','text/html; charset=utf-8');
    return res.end(fixture(Number(id)));
  }
  const log=counts.get(id);
  if(!log)return reject();
  if(part==='counts')return res.end(JSON.stringify(log));
  if(!/^(?:[6-9]|1[0-2])$/.test(part))return reject();
  log.push(Number(part));
  console.log(id,log.join(','));
  res.setHeader('Content-Type','application/octet-stream');
  res.end(Buffer.alloc(12*1048576,Number(part)));
});
server.listen(0,'127.0.0.1',()=>archives.forEach((file,i)=>console.log(file,'http://127.0.0.1:'+server.address().port+'/'+i)));
setTimeout(()=>server.close(),900000);
