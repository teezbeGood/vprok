<img src="assets/icon128.png" width="64" height="64" alt="">

# Vprok

**Pause a video and let it buffer.** Vprok for Chrome 111+ shows how much playback time you have in reserve and keeps loading on compatible players. Leave the tab open. You can close the popup.

[Русский](README.md) · [Privacy](PRIVACY.md) · [Building](CONTRIBUTING.md)

## Install 2.0

Extract `vprok-2.0.0-chrome.zip` to a permanent folder. In `chrome://extensions/` enable Developer mode, click Load unpacked and select the folder containing `manifest.json`. From a source build select `dist/universal/`.

To update, replace the files in the same folder and click Reload on the extension card. Reload video pages once you no longer need the current cache.

## Use Vprok

1. Start a video on an HTTPS page and open the popup.
2. Choose **Connect once** until reload or **Always on this site** to grant access to this HTTPS host. **Disable on this site** stops prefetch and removes automatic connection. Incognito supports one-time connections only.
3. Choose a mode. Default leaves loading to the player and clears the extra queue.

Compatible hls.js players can target two or five minutes. **To end** also queues supported unencrypted segments when the loader is available. Shaka Player and dash.js support buffer targets on exposed instances. Direct MP4, M4V, WebM and Ogg files use browser-managed preloading. Live, protected and other HTML5 media may offer measurement only. Cross-origin embeds may be inaccessible.

Mint shows player buffer and violet shows extra cache. By default each queue can hold 512 MiB within a shared 1 GiB budget across tabs. Active tabs have priority for free space. Player buffers and total traffic are separate. Reloading clears the extra cache. Chrome may suspend background tabs.

Vprok has no permanent host permissions at installation and keeps no viewing history. [Privacy policy](PRIVACY.md).

## Build and license

With Node.js 22.18+ run `npm ci` and `npm run check`. The unpacked extension, ZIP and SHA-256 checksum appear in `dist/`. Run `npm run dev` to watch for changes. [Build and CI guide](CONTRIBUTING.md).

© 2026 [teezbeGood](https://github.com/teezbeGood). [GNU GPL version 3 only](LICENSE) (SPDX `GPL-3.0-only`).
