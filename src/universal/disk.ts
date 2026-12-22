// Runs only in the extension worker. Every live player port owns a private
// directory. Never accept paths, URLs, or another document's session ID.
var VprokDisk = (() => {
  const folder='vprok-queue-v1';
  const max=16*1024*1024;
  // All ports from a prior worker are invalid. Sweep before the first write,
  // also on startup after a crash even when no video is opened.
  let root:Promise<FileSystemDirectoryHandle>;
  function prepare(){
    return root??=navigator.storage.getDirectory().then(async dir=>{
      try { await dir.removeEntry(folder,{recursive:true}); }
      catch(e){ if(e.name!=='NotFoundError')throw e; }
      return dir;
    }).catch(e=>{root=null;throw e});
  }
  const sweep=()=>{if(globalThis.navigator?.storage?.getDirectory)void prepare().catch(()=>{});};
  chrome.runtime.onStartup?.addListener(sweep);
  chrome.runtime.onInstalled?.addListener(sweep);

  return function open(port:chrome.runtime.Port,c:Candidate){
    const name=crypto.randomUUID();
    let parent:FileSystemDirectoryHandle,dir:FileSystemDirectoryHandle;
    let used=0,closed=false,queued=0;
    const sizes=new Map<number,number>();
    let tail=Promise.resolve();
    async function clear(){
      if(parent)await parent.removeEntry(name,{recursive:true});
      sizes.clear();
      used=0;
      parent=dir=null;
    }
    async function processRequest({op,id,data}:DiskRequest){
      if(closed || !c.enabled)throw Error();
      if(op==='clear'){await clear();return;}
      if(!Number.isSafeInteger(id)||id<1)throw Error();
      const key=String(id);
      const size=sizes.get(id);
      if(op==='put'){
        if(!(data instanceof ArrayBuffer) || !data.byteLength || data.byteLength>max ||
          size || sizes.size>=8192 || used+data.byteLength>c.budget*1048576)throw Error();
        if(!dir){
          parent=await (await prepare()).getDirectoryHandle(folder,{create:true});
          dir=await parent.getDirectoryHandle(name,{create:true});
        }
        if(closed)throw Error();
        const file=await dir.getFileHandle(key,{create:true});
        try{
          const out=await file.createWritable();
          try {await out.write(data); await out.close();}
          catch(e){await out.abort().catch(()=>{});throw e}
        }catch(e){await dir.removeEntry(key).catch(()=>{});throw e}
        sizes.set(id,data.byteLength);
        used+=data.byteLength;
      }else if(op==='get' && size){
        const file=await (await dir.getFileHandle(key)).getFile();
        if(file.size!==size)throw Error();
        return file.arrayBuffer();
      }else if(op==='drop' && size){
        await dir.removeEntry(key);
        sizes.delete(id);
        used-=size;
      }else throw Error();
    }
    function reply(seq:number,ok:boolean,data?:ArrayBuffer){
      if(seq && !closed)try{port.postMessage({disk:true,seq,ok,data})}catch{}
    }
    return {
      request(request:DiskRequest){
        const seq=request.seq;
        if(queued>=6 && (request.op==='put'||request.op==='get')){reply(seq,false);return;}
        queued++;
        tail=tail.then(()=>processRequest(request)).then(
          data=>reply(seq,true,data),()=>reply(seq,false)
        ).finally(()=>{queued--});
      },
      close(){
        closed=true;
        void tail.then(clear).catch(()=>{});
      }
    };
  };
})();
