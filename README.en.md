<img src="assets/icon128.png" width="64" height="64" alt="">

# Vprok

**Pause a video and let it buffer.** Vprok for Chrome 111+ shows how much playback time you have in reserve and keeps loading on compatible players. Leave the tab open. You can close the popup.

[Русский](README.md) · [Privacy](PRIVACY.md) · [Contributing](CONTRIBUTING.md#contributing-a-change)

## Install

Extract `vprok-2.4.0-chrome.zip` to a permanent folder. In `chrome://extensions/` enable Developer mode, click Load unpacked and select the folder containing `manifest.json`. From a source build select `dist/universal/`.

When upgrading from a version without the timer, click Reload on the extension card once in `chrome://extensions/`. Then rebuild or extract each new ZIP into the same folder. Vprok checks local files on browser startup and every five minutes. No site visit is needed. Permission changes require a manual extension reload.

During playback, prefetching or while extra segments remain cached, Vprok checks again in about a minute. Close the tab after viewing to allow the update. Vprok reconnects to authorized pages without reloading them. One-time access requires another click.

## Use Vprok

1. Start a video on an HTTPS page and open the popup.
2. For a video on the page, select **Connect once**. For an embedded player, check the displayed host and select **Connect player**. Confirm access in Chrome. Vprok remembers the site and player together. If the player does not connect immediately, reload the page and start playback.
3. Choose a mode. Default leaves loading to the player and clears the extra queue.

Compatible hls.js players can target two or five minutes. **To end** also queues supported unencrypted segments when the loader is available. Shaka Player and dash.js support buffer targets on exposed instances. Direct MP4, M4V, WebM and Ogg files use browser-managed preloading. Live, protected and other HTML5 media may offer measurement only. Direct HTTPS embeds are detected by size and video hints. Nested, hidden, redirected or sandboxed frames may be inaccessible.

Use Settings to enable **Always on this site**, disconnect a player or disable a site. Incognito supports one-time connections without cross-origin embeds.

Mint shows player buffer and violet shows extra cache. By default each queue can hold 512 MiB within a shared 1 GiB budget across tabs. Active tabs have priority for free space. Limits exclude playback buffers, temporary copies and total traffic. Chrome may suspend background tabs.

For **To end**, choose how to store the extra queue in Settings.

- **Auto · RAM and disk** is the default. Up to 64 MiB of nearby segments per queue stay in RAM. Later segments temporarily use the extension’s private storage in the browser profile. Disk caching requires [binary extension messaging](https://developer.chrome.com/blog/structured-clone-messaging) in Chrome 148+. If writing fails, a rolling memory buffer remains available. Hover over cache usage to see the split.
- **RAM only** uses memory up to the selected limit. Incognito always uses RAM only. Switching to this mode clears disk segments and may require fetching them again.

The time beside the speed estimates when the cache will fill or the video will finish downloading, whichever comes first. Downloaded segments remain available for rewinding within the limit. When space runs low, the oldest segments behind playback are evicted first. Hover over the cache meter to see continuous coverage in both directions. Switching quality or source may require a fresh download. Closing or reloading the tab clears the queue. After an interruption, leftover files are removed the next time the extension starts.

Vprok has no permanent host permissions at installation and keeps no viewing history. [Privacy policy](PRIVACY.md).

## Build and license

With Node.js 22.18+ run `npm ci` and `npm run check`. The unpacked extension, ZIP and SHA-256 checksum appear in `dist/`. Run `npm run dev` to watch for changes. [Build and CI guide](CONTRIBUTING.md).

© 2026 [teezbeGood](https://github.com/teezbeGood). [GNU GPL version 3 only](LICENSE) (SPDX `GPL-3.0-only`).
