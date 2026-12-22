// A registration may match this host on many pages. Only ask the worker about
// a direct HTTPS embed. The worker checks the exact pair before loading code.
(() => {
  const parents=location.ancestorOrigins;
  if (chrome.extension?.inIncognitoContext || parents.length!==1 ||
      !parents[0].startsWith('https://') || parents[0]===location.origin ||
      globalThis.origin!==location.origin || !innerWidth || !innerHeight) return;
  if (globalThis.vprokEmbedPending) return;
  globalThis.vprokEmbedPending=true;
  chrome.runtime.sendMessage({type:'vprokEmbed',parent:parents[0]})
    .catch(()=>{}).finally(()=>{globalThis.vprokEmbedPending=false});
})();
