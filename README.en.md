<img src="assets/icon128.png" width="64" height="64" alt="">

# Vprok

**Pause a video and let it buffer.** On compatible players, Vprok keeps fetching video after the player's own buffer fills. You can close the extension popup. Leave the video tab open.

**[Download Vprok for Chrome](https://github.com/teezbeGood/vprok/releases/latest)** · [Русский](README.md) · [Changelog](CHANGELOG.md)

## Install

1. Under **Assets** on the latest release, download the file ending in `-chrome.zip`. Extract it to a permanent folder.
2. In Chrome 111 or later, open `chrome://extensions/` and enable **Developer mode**.
3. Click **Load unpacked** and select the folder containing `manifest.json`.

## Buffer a video

1. Start a video on an HTTPS page and open Vprok.
2. For a video on the page, click **Connect once**. For a player embedded from another site, check its domain, click **Connect player** and confirm access in Chrome. Vprok remembers the site and player together.
3. Select **To end** if available and pause the video. The large counter estimates how long you can watch without fetching more data. Mint shows the player buffer and violet shows the extra cache.

In Settings, enable **Always on this site**, disconnect a player or disable a site. **Default** restores the player's settings and clears the extra cache.

### Supported players

| Source | Available controls |
| --- | --- |
| Compatible hls.js players, including some Flowplayer, Kodik and Vidstack integrations | Two or five minutes. **To end** also queues supported unencrypted segments when the loader is accessible |
| Shaka Player and dash.js with accessible controls | Two or five minutes |
| Direct HTTPS links to MP4, M4V, WebM and Ogg | **Auto** asks Chrome to preload media |
| Other HTML5 players, live streams and protected media | Buffer measurement where available |

If Vprok cannot find the video, start playback and click **Search again**. Some players need a page reload after you grant access. Hidden, nested, sandboxed or redirected embeds may be inaccessible. Chrome can suspend background tabs. If the buffer keeps running out, try a lower video quality.

## Rewinding and cache usage

In **To end** mode, hover over the cache meter to see continuous coverage ahead and behind, plus RAM and disk usage. The estimate beside the speed counts down to a full cache or the end of the video, whichever comes first.

Each player can hold 512 MiB by default, within a shared 1 GiB budget across tabs. Active tabs have priority. These limits cover stored segments. The player's buffer, temporary copies and total traffic are separate.

- **Auto · RAM and disk** is the default. Up to 64 MiB of nearby segments per queue stay in RAM. Other segments can use temporary storage in the browser profile. Disk caching requires [binary messaging](https://developer.chrome.com/blog/structured-clone-messaging) in Chrome 148+. If writes fail, a limited memory buffer remains available.
- **RAM only** uses memory up to your chosen limit. Switching to it clears disk segments. Incognito always uses RAM and supports one-time connections without cross-origin embeds.

When space runs low, the oldest segments behind playback are evicted first. Changing source or quality may require a fresh download. Closing or reloading the tab clears the cache. If cleanup is interrupted, leftover files are removed the next time the extension starts.

Vprok stores settings locally, keeps no viewing history and requests permanent site access only when you connect. [Privacy policy](PRIVACY.md)

## Update

Extract the new ZIP into the same folder. Vprok checks local files on browser startup and every five minutes. It does not download releases from GitHub. During playback, prefetching or while cached segments remain, it retries in about a minute. Close the tab after viewing to release the cache.

Reload the extension in `chrome://extensions/` if permissions change or the installed version predates the timer. Reconnect one-time sessions. To use the new player code on an open page, reload it once you no longer need the buffer.

## Development

Use Node.js 22.18+ and npm. From the repository root, run these commands.

```sh
npm ci
npm run check
```

Load `dist/universal/` as an unpacked extension. The ZIP and SHA-256 file appear in `dist/`. Use `npm run dev` to rebuild on edits.

[Architecture](docs/architecture.md) · [Testing and benchmarks](docs/testing.md) · [CI and releases](docs/release.md) · [Contributing](CONTRIBUTING.md)

© 2026 [teezbeGood](https://github.com/teezbeGood) · [GNU GPL version 3 only](LICENSE) (`GPL-3.0-only`)
