// node --expose-gc tests/cache-bench.cjs dist/vprok-2.1.2-chrome.zip ram
// node --expose-gc tests/cache-bench.cjs dist/vprok-2.2.0-chrome.zip hybrid
// Fixed-size payload benchmark. The browser's OPFS bridge is replaced by temp files.
const fs=require('node:fs'), vm=require('node:vm'), path=require('node:path'), os=require('node:os');
const {unzipSync}=require('fflate');
const assert=require('node:assert/strict');
const [, , archive, mode]=process.argv;
const files=unzipSync(fs.readFileSync(archive));
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'vprok-bench-'));
const MiB=1024*1024;
const video={currentTime:1,duration:1572,paused:true,isConnected:true,addEventListener(){},removeEventListener(){},
 buffered:{length:1,start:()=>0,end:()=>36}};
const document=new EventTarget(),window=new EventTarget();
document.querySelectorAll=()=>[video];
const fragments=Array.from({length:262},(_,sn)=>({sn,type:'main',duration:6,start:sn*6,url:'https://example.test/'+sn}));
const hls={media:video,latestLevelDetails:{live:false,fragments},config:{maxBufferLength:30,maxMaxBufferLength:60,loader:class{}}};
window.player={flowApi:{engine:{hlsjs:hls}}};
let result,count=0;
const fetch=async()=>{const block=new Uint8Array(MiB).fill(++count);let done=false;
 return {status:200,headers:{get:()=>null},body:{getReader:()=>({
 read:async()=>done?{done:true}:(done=true,{value:block}),releaseLock(){}})}}};
document.addEventListener('vprok:result',e=>result=JSON.parse(e.detail));
document.addEventListener('vprok:disk',e=>{
 const {op,id,seq,data}=e.detail;
 if(op==='put')fs.writeFileSync(path.join(temp,String(id)),new Uint8Array(data));
 if(op==='get')throw Error('unexpected read');
 if(seq)document.dispatchEvent(new CustomEvent('vprok:disk-result',{detail:{seq,ok:true}}));
});
function poll(){document.dispatchEvent(new CustomEvent('vprok:apply',{detail:JSON.stringify({
 target:-1,index:0,limitMiB:256,hybrid:mode==='hybrid'
})}))}
function measure(){global.gc();global.gc();const {rss,arrayBuffers}=process.memoryUsage();
 return {rss,arrays:arrayBuffers}}
(async()=>{
 try{
  vm.runInNewContext(Buffer.from(files['player.js']).toString(),{window,document,fetch,AbortController,CustomEvent,
   performance,crypto,location:{hostname:'kodikplayer.com'},setTimeout,clearTimeout,ArrayBuffer,Uint8Array});
  const before=measure();poll();
  await new Promise(setImmediate);poll();
  assert.equal(result.bytes,256*MiB);assert.equal(count,256);
  const after=measure();
  const disk=fs.readdirSync(temp).reduce((n,file)=>n+fs.statSync(path.join(temp,file)).size,0);
  assert.equal(disk,mode==='hybrid'?192*MiB:0);
  console.log({mode,segments:count,totalMiB:result.bytes/MiB,diskMiB:disk/MiB,
   arraysMiB:(after.arrays-before.arrays)/MiB,rssDeltaMiB:(after.rss-before.rss)/MiB});
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
})();
