# Developing Vprok

Use Node.js 22.18 or newer with npm. Install the pinned dependencies with `npm ci`. Build tools run locally and are excluded from the browser package.

| Command | Result |
| --- | --- |
| `npm run build` | Compile TypeScript, verify the extension and write the unpacked folder, ZIP and SHA-256 |
| `npm run dev` | Rebuild when sources or assets change |
| `npm run lint` | Type-check the browser scripts and Node build tools |
| `npm test` | Build and run Node tests against the generated files |
| `npm run check` | Type-check, build and run all tests |
| `npm run privacy` | Regenerate PRIVACY.md from the local bilingual page |

## Architecture

- `src/core/` holds the queue, monitor, document session, preference client and cross-tab memory scheduler.
- `src/adapters/` identifies compatible media instances. Only the MAIN-world player bundle interacts with page APIs. Keep privileged calls in the extension context.
- `src/ui/` supplies the popup, appearance and translations.
- `src/universal/` handles site permission requests, registration and worker messages.
- `assets/` contains the MV3 manifest, local HTML, icons, CSS and Chrome locales. `tools/icons.cjs` regenerates the icons.
- `tools/package.mts` assembles an explicit list of runtime files. Never place credentials, private URLs or personal viewing data in fixtures.

## Testing in Chrome

Load `dist/universal/` in developer mode. Rebuild after edits, reload the extension card and open a fresh video document. Check one-time connection, permission refusal, automatic connection after reload and disconnection. Check a same-origin embed and a foreign embed. Verify that Default restores player settings. Test private tabs, light and dark themes, and both languages.

### Reproduce the cache comparison

Keep the 2.1.2 and 2.2.0 ZIPs in `dist/`. Run `node tests/browser-bench.cjs` and visit the printed loopback URL. Measure each build in a fresh tab, then test the cold read and cleanup. The server closes after 15 minutes. Each run generates 256 synthetic 1 MiB blocks locally. The harness runs the archived player and preferences code with a simulated loader and port, using structured cloning and the new disk module in a dedicated worker. It measures the test page and worker with `measureUserAgentSpecificMemory` when available. This is a steady-state comparison, excluding the rest of the browser. Verify the installed extension separately on a real player.

For a Node cross-check use `node --expose-gc tests/cache-bench.cjs dist/vprok-2.1.2-chrome.zip ram` and `node --expose-gc tests/cache-bench.cjs dist/vprok-2.2.0-chrome.zip hybrid`. The Node adapter uses disposable files and reports retained buffers and process RSS.

### Reproduce the rewind test

Run `node tests/rewind-bench.cjs dist/vprok-2.4.0-chrome.zip` with one or more trusted local builds. Open each loopback URL in turn and click **Run rewind test**. The harness simulates a player seeking from 67 seconds back to 1 second. The local HTTP server counts every request for seven synthetic 12 MiB segments with HTTP caching disabled. The test checks all seven payloads, including reads from browser OPFS. Expect seven total requests, zero repeats and zero disk usage after cleanup. The older 2.2.0 build repeats all seven requests.

## Unpacked updates

The builder writes `build.json` last. Its ID is derived from sorted file hashes before the updater constants are inserted. The final checksums cover all shipped files except the marker itself. These checks detect incomplete copies and do not authenticate a publisher. Use a trusted local build directory. A changed package with the same version can reload. Downgrades and changed permission lists require manual intervention.

Test by loading the unpacked extension, rebuilding with a visible change and waiting for the alarm without opening a site. Check that a playing tab defers the update and that saved connections return without page navigation. The existing MAIN-world playback engine remains in an open document until navigation.

## Release

Keep the version in package.json, package-lock.json, assets/manifest.json and assets/privacy.html aligned. Update the documentation, run `npm run privacy` and `npm run check`. Verify the checksum from `dist/` with `shasum -a 256 -c *.zip.sha256` on macOS. A Chrome package has manifest.json at its root.

GitHub Actions runs on pushes to main, pull requests to main, version tags and manual triggers. Each tag must equal v followed by the package version. The workflow retains the ZIP and checksum for 14 days. It does not publish a release or submit to the Chrome Web Store.
