// MAIN-world endpoint. Only opaque numeric keys and one fragment at a time
// cross the document bridge. Missing/unloaded monitors cannot stall playback.
let sequence=0;
const pending=new Map<number,(reply:DiskReply)=>void>();
document.addEventListener('vprok:disk-result',e=>{
  const reply=e.detail;
  if(reply)pending.get(reply.seq)?.(reply);
});
export function discard(id?:number){
  document.dispatchEvent(new CustomEvent('vprok:disk',{detail:{
    op:id?'drop':'clear',id:id||0,seq:0
  }}));
}
export function transfer(id:number,data?:ArrayBuffer){
  const seq=++sequence;
  return new Promise<DiskReply>(resolve=>{
    const finish=(reply:DiskReply)=>{
      clearTimeout(timer);
      pending.delete(seq);
      resolve(reply);
    };
    const timer=setTimeout(()=>finish({seq,ok:false}),data?5000:1500);
    pending.set(seq,finish);
    document.dispatchEvent(new CustomEvent('vprok:disk',{detail:{
      op:data?'put':'get',id,seq,data
    }}));
  });
}
