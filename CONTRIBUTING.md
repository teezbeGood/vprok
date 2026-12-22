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

## Release

Keep the version in package.json, package-lock.json, assets/manifest.json and assets/privacy.html aligned. Update the documentation, run `npm run privacy` and `npm run check`. Verify the checksum from `dist/` with `shasum -a 256 -c *.zip.sha256` on macOS. A Chrome package has manifest.json at its root.

GitHub Actions runs on pushes to main, pull requests to main, version tags and manual triggers. Each tag must equal v followed by the package version. The workflow retains the ZIP and checksum for 14 days. It does not publish a release or submit to the Chrome Web Store.
