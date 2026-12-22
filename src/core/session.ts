// One set of isolated-world listeners per extension context and document.
// Old content scripts may still receive DOM events after runtime.reload().
(() => {
  const version = chrome.runtime.getManifest().version;
  if (globalThis.vprokSession?.current()) return;
  const runtime = chrome.runtime;
  const life = new AbortController();
  const modules = new Set<string>();
  function current() {
    try { return !!runtime.id && runtime.getManifest().version === version && !life.signal.aborted; }
    catch { return false; }
  }
  document.dispatchEvent(new Event('vprok:rebind'));
  document.addEventListener('vprok:rebind', () => {
    if (!current()) life.abort();
  }, {signal:life.signal});
  globalThis.vprokSession = {
    current, version, signal:life.signal, stop:()=>life.abort(),
    enter(name) {
      if (life.signal.aborted || modules.has(name)) return false;
      modules.add(name);
      return true;
    }
  };
})();
