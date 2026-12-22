// Local-only comparison of built players. Simulate the HLS loader and extension
// ports, use real structured cloning, a dedicated worker and browser OPFS.
const http=require('node:http'),fs=require('node:fs');
const {unzipSync}=require('fflate');
const builds=['2.1.2','2.2.0'].map(v=>unzipSync(fs.readFileSync('dist/vprok-'+v+'-chrome.zip')));
const source=(n,key)=>Buffer.from(builds[n][key+'.js']).toString();
const worker=`
const chrome={runtime:{}};
`+source(1,'disk')+`
const store=VprokDisk({postMessage:m=>postMessage(m)},{enabled:true,budget:256});
onmessage=({data:m})=>{
 if(m.disk)store.request(m.disk);
 else if(m.close)store.close();
 else postMessage({enabled:true,budget:256});
};`;
const fixture=`
const version=document.title;
const hybrid=version==='2.2.0',unit=1048576;
const video=document.querySelector('video'),output=document.querySelector('pre');
const log=line=>output.textContent+=line+'\\n';
const worker=new Worker('/worker.js');
const port={postMessage:v=>worker.postMessage(v),onDisconnect:{addListener(){}},
 onMessage:{addListener:fn=>worker.onmessage=e=>fn(e.data)}};
const fragments=Array.from({length:262},(_,sn)=>({sn,type:'main',duration:6,start:sn*6,url:'https://video.invalid/'+sn}));
let boundary=36;
Object.defineProperties(video,{duration:{get:()=>1572},currentTime:{get:()=>1},
 buffered:{get:()=>({length:1,start:()=>0,end:()=>boundary})}});
class Loader {constructor(){this.stats={loading:{}}} load(){log('Unexpected network fallback')}}
video.hls={media:video,latestLevelDetails:{live:false,fragments},
 config:{maxBufferLength:30,maxMaxBufferLength:60,loader:Loader}};
let result,count=0;
const fakeFetch=async()=>{
 const block=new Uint8Array(unit).fill(++count);
 let done=false;
 return {status:200,headers:{get:()=>null},body:{getReader:()=>({
   read:async()=>done?{done:true}:(done=true,{value:block}),releaseLock(){}})}};
};
document.addEventListener('vprok:result',e=>result=JSON.parse(e.detail));
function poll(target=-1){document.dispatchEvent(new CustomEvent('vprok:apply',{detail:JSON.stringify({
 target,index:0,limitMiB:256,hybrid
})}))}
const fmt=n=>(n/unit).toFixed(1)+' MiB';
async function memory(label){
 if(performance.measureUserAgentSpecificMemory){
  try{log(label+' · UA '+fmt((await performance.measureUserAgentSpecificMemory()).bytes))}catch(e){log(e.message)}
 }
 log(label+' · JS '+fmt(performance.memory.usedJSHeapSize));
}
async function files(dir){
 let size=0;
 for await(const h of dir.values())size+=h.kind==='file'?(await h.getFile()).size:await files(h);
 return size;
}
const diskSize=async()=>files(await navigator.storage.getDirectory());
const btn=document.querySelector('button');
const finish=document.querySelector('#finish');
const start=async()=>{
 btn.disabled=true;
 await memory('Before');
 log('Loading');
 const timer=setInterval(async()=>{
  poll();
  if(!['end','full','limited'].includes(result.state))return;
  clearInterval(timer);
  const disk=await diskSize();
  log('Transfers '+count+' · total '+fmt(result.bytes)+' · RAM '+fmt(result.bytes-disk)+' · OPFS '+fmt(disk));
  log('State '+result.state+' · failed '+!!result.diskFailed);
  await memory('After');
  finish.disabled=false;
  log('Ready');
 },150);
 poll();
};
finish.onclick=async()=>{
 finish.disabled=true;
 const frag=fragments[205];
 const loader=new video.hls.config.fLoader();
 loader.load({frag,url:frag.url,responseType:'arraybuffer'},{},{onSuccess:async r=>{
  const data=new Uint8Array(r.data);
  log('Cold read '+(data.length===unit && data.every(v=>v===200)?'OK':'FAILED'));
  boundary=42;poll();
  if(hybrid)await new Promise(resolve=>{
   const check=setInterval(()=>{poll();if(result.diskBytes===191*unit){clearInterval(check);resolve()}},100);
  });
  log('After consuming 1 MiB · total '+fmt(result.bytes)+' · RAM '+fmt(result.bytes-(result.diskBytes||0)));
  poll(0);
  worker.postMessage({close:true});
  const timer=setInterval(async()=>{if(await diskSize()===0){clearInterval(timer);log('Clean · OPFS 0 MiB')}},100);
 }});
};
log('Version '+version+' · isolated '+crossOriginIsolated);
`;
const pages=builds.map((_,n)=>{
 const version=n?'2.2.0':'2.1.2';
 return '<!doctype html><meta charset=utf-8><title>'+version+'</title><h1>Vprok · '+version+'</h1><video hidden></video>'+
 '<button disabled>Measure 256 MiB</button> <button disabled id=finish>Test read and clear</button> <a href="/'+(1-n)+'">Other version</a><pre></pre><script>'+
 fixture+';((fetch)=>{'+source(n,'player')+'})(fakeFetch);'+
 '((chrome)=>{'+source(n,'preferences')+
 'const vote=VprokPrefs.election(()=>{btn.disabled=false;btn.onclick=start});vote(1,{limit:256,hybrid});})({runtime:{connect:()=>port}});</script>';
});
const server=http.createServer((req,res)=>{
 if(req.headers.host!=='127.0.0.1:'+server.address().port || !['/0','/1','/worker.js'].includes(req.url)){
  res.writeHead(404);return res.end();
 }
 res.writeHead(200,{'Content-Type':req.url==='/worker.js'?'text/javascript':'text/html; charset=utf-8',
  'Cache-Control':'no-store','Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp',
  'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline' 'self'; worker-src 'self'; frame-ancestors 'none'"});
 res.end(req.url==='/worker.js'?worker:pages[Number(req.url.slice(1))]);
});
server.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/0'));
setTimeout(()=>server.close(),900000);
