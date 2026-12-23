# Testing Vprok

Use the [development setup](../README.en.md#development) first. Run commands from the project root with Node.js 22.18+.

| Command | What it covers |
| --- | --- |
| `npm run check` | Type checks, build and full test suite |
| `npm run lint` | TypeScript checks for browser code and build tools |
| `npm test` | Rebuild and test the generated extension |
| `npm run build` | Package the unpacked directory, ZIP and SHA-256 file |
| `npm run dev` | Watch sources and rebuild |
| `npm run privacy` | Regenerate `PRIVACY.md` after editing the bilingual HTML |

For a focused run, build first. For example, `node --test tests/buffer.test.cjs` reads the current files in `dist/universal/`.

## Check the affected behavior in Chrome

Load `dist/universal/` in developer mode. After rebuilding, reload the extension and open a fresh video page. Select the checks that match your change.

| Area | Check | Expected result |
| --- | --- | --- |
| Access | Connect once, then try persistent access. Decline a permission request and later revoke a grant. | Only authorized pages reconnect. Disconnect restores the player settings. |
| Embeds | Try a same-origin player and a direct third-party frame on two parent sites. | A remembered site/player pair only applies to that pair. |
| Playback | Pause a compatible video in **To end**, resume, seek back and change quality. | Coverage grows while paused. Retained segments can be replayed. Another quality cannot reuse stale bytes. |
| Storage | Compare Auto, RAM only and incognito. Try a full queue and a second tab. | RAM only and incognito leave no extension video files. The shared limit still applies. |
| Interface | Switch languages and themes. Hover over the cache meter. | Russian and English show forward and backward coverage, RAM and disk usage. |
| Local reload | Rebuild with a visible UI change. Let the alarm run without opening a site. Repeat during playback. | Idle copies reload. Active sessions defer the update. Reopen a page to test new player code. |

## Count requests after a rewind

Use a trusted local ZIP. This command selects the archive for the checked-out package version.

```sh
version=$(node -p "require('./package.json').version")
node tests/rewind-bench.cjs "dist/vprok-$version-chrome.zip"
```

Open the printed loopback URL and click **Run rewind test**. The harness simulates hls.js seeking from 67 seconds back to 1 second. A local HTTP server counts requests for seven synthetic 12 MiB segments with HTTP caching disabled. The browser checks the bytes and exercises OPFS. Expect **seven requests total, zero repeats and zero disk usage after cleanup**.

Pass additional ZIP paths to compare builds. Open each URL in turn. The original 2.2.0 control repeats all seven requests. On a real player, a rising hit counter proves reuse but cannot establish the total number of network requests.

## Reproduce the historical RAM and disk comparison

This benchmark targets the archived 2.1.2 and 2.2.0 builds specifically. Place both ZIPs in `dist/` and run `node tests/browser-bench.cjs`. Open each version in a fresh tab. Measure the steady state, then test the cold read and cleanup. The local server closes after 15 minutes.

The harness generates 256 synthetic 1 MiB blocks. It simulates the loader and extension port, uses structured cloning and runs the disk module in a dedicated worker. Where available, `measureUserAgentSpecificMemory` measures the page and worker. The rest of the browser is outside that measurement.

For a Node cross-check, the adapter uses disposable files and reports retained buffers and process RSS.

```sh
node --expose-gc tests/cache-bench.cjs dist/vprok-2.1.2-chrome.zip ram
node --expose-gc tests/cache-bench.cjs dist/vprok-2.2.0-chrome.zip hybrid
```
