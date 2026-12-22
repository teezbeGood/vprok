// Shared MV3 worker. Only the winning frame in each tab may change a player.
// The pool covers retained segment payloads, excluding browser-owned buffers.
(() => {
  const groups = new Map<number,Map<chrome.runtime.Port,Candidate>>();
  let pool = 1024;
  let ready = false;
  let revision = 0;

  function elect() {
    if (!ready) return;
    const queues = [];
    for (const group of groups.values()) {
      let best = 0, winner:Candidate;
      for (const c of group.values()) {
        if (c.score > best) { best = c.score; winner = c; }
      }
      for (const c of group.values()) {
        c.enabled = c === winner;
        c.budget = 0;
        if (c.enabled && c.limit) queues.push(c);
      }
    }
    // Weighted fair shares. Redistribute spare space from small site caps.
    // Never shrink a filled cache just because the user changed tabs.
    let left = pool;
    const used = queues.reduce((n,c)=>n+c.used,0);
    if (used <= pool) {
      for (const c of queues) { c.budget = c.used; left -= c.used; }
    }
    let waiting = queues.filter(c=>c.limit>c.budget);
    while (left && waiting.length) {
      const weight = waiting.reduce((n,c)=>n+c.weight,0);
      const available = left;
      waiting.sort((a,b)=>b.weight-a.weight);
      for (const c of waiting) {
        const share = Math.max(1, Math.floor(available*c.weight/weight));
        const grant = Math.min(left, share, c.limit-c.budget);
        c.budget += grant;
        left -= grant;
      }
      waiting = waiting.filter(c=>c.budget<c.limit);
    }
    // Send reductions before increases. Stable shares produce no port traffic.
    const changes = [];
    for (const group of groups.values()) for (const [port,c] of group) {
      if (c.enabled === c.sent && c.budget === c.previous) continue;
      changes.push({port,c,delta:c.budget-(c.previous||0)});
    }
    for (const {port,c} of changes.sort((a,b)=>a.delta-b.delta)) {
      c.sent = c.enabled;
      c.previous = c.budget;
      try { port.postMessage({enabled:c.enabled,documentId:port.sender.documentId,budget:c.budget}); } catch {}
    }
  }

  function configure(value?:number) {
    pool = [256,512,1024,2048,4096].includes(value) ? value : 1024;
    ready = true;
    elect();
  }
  chrome.storage?.onChanged?.addListener((changes,area)=>{
    if (area==='local' && changes.poolMiB) {
      revision++;
      configure(changes.poolMiB.newValue);
    }
  });
  if (chrome.runtime.onConnect) chrome.storage.local.get('poolMiB').then(
    value=>{if (!revision) configure(value.poolMiB);},
    ()=>{if (!revision) configure();}
  );
  chrome.runtime.onConnect?.addListener(port=>{
    const sender = port.sender;
    if (port.name!=='vprok-player' || !sender?.tab || sender.id!==chrome.runtime.id ||
        !canMonitor(sender)) return;
    const id = sender.tab.id;
    const group = groups.get(id) || new Map();
    groups.set(id,group);
    const c:Candidate = {score:0,weight:1,limit:0,used:0};
    group.set(port,c);
    port.onMessage.addListener(({score,limit,used,foreground,playing,idle}:Vote)=>{
      c.score = Number.isFinite(score) ? score : 0;
      c.weight = 1 + Number(playing===true) + 2*Number(foreground===true);
      c.limit = [256,512,1024,2048,4096].includes(limit) ? limit : 0;
      c.used = Number.isInteger(used) ? Math.min(c.limit,Math.max(0,used)) : 0;
      if (idle) c.limit = c.used;
      elect();
    });
    port.onDisconnect.addListener(()=>{
      group.delete(port);
      if (!group.size) groups.delete(id);
      elect();
    });
  });
})();
