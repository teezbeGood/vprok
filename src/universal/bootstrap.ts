// A stored site grant does not authorize an embed on another site.
if (!chrome.extension?.inIncognitoContext && globalThis.origin===location.origin &&
    Array.from(location.ancestorOrigins).every(parent=>parent===location.origin)) {
  chrome.runtime.sendMessage({type:'vprokAuto'}).catch(()=>{});
}
