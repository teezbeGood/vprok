// Shared by the popup and the isolated content script, never exposed as a page global.
var VprokSettings = (() => {
  const limits = [256, 512, 1024, 2048, 4096];
  const defaults:BufferSettings = { target: 0, limitMiB: 512 };

  function normalize({ target, limitMiB }:Partial<BufferSettings>):BufferSettings {
    return {
      target: [-1, 0, 120, 300].includes(target) ? target : defaults.target,
      limitMiB: limits.includes(limitMiB) ? limitMiB : defaults.limitMiB
    };
  }

  function label(mib:number) {
    return mib >= 1024 ? (mib / 1024) + ' ГиБ' : mib + ' МиБ';
  }

  return { limits, defaults, normalize, label };
})();
