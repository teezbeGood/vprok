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

## Reporting a problem or proposing work

Search existing issues first. Choose a [bug report, feature request or development task](https://github.com/teezbeGood/vprok/issues/new/choose). For bugs, give a minimal reproduction and separate observations from a suspected cause. For larger UI or behavior changes, discussing the goal first can save rework. A linked issue is optional.

The development task form also works as an agent brief. Specify what should stay unchanged and how to verify the result. Review agent output before submitting it. Follow [AGENTS.md](AGENTS.md) for evidence and attribution. The [PR template](.github/pull_request_template.md) reserves the first section for human comments.

## Contributing a change

1. Start a focused branch from the latest `main`. If you do not have write access, fork the repository and push the branch to your fork.
2. Add a regression test for a bug fix when possible. Run `npm run check` and test the affected behavior in Chrome. For UI changes, check both languages and themes. Remove personal data, tokens and signed media URLs from screenshots and logs.
3. Open a pull request targeting `main`. Explain the user impact, how you checked it and any changes to permissions, storage or network requests. Leave generated archives and `dist/` out of the commit.
4. Update the branch if `main` moves. Wait for the required `build` check and address review feedback before merging. Use a pull request for every change, including maintainer changes. A second reviewer is optional.

Keep release tags and version bumps separate from routine contributions. For a release PR, follow the release steps below.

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

## Continuous integration

| Trigger | Result |
| --- | --- |
| Pull request to `main` | Type checks, build, tests, release notes preview and checksum verification |
| Manual run in Actions | Same checks, with no publication |
| Merge to `main` | CodeQL runs independently. The extension build does not repeat. |
| New `vX.Y.Z` tag | Full checks, tag validation and publication from the verified artifact |

The build has read-only access and retains the ZIP, checksum and release notes for 14 days. Only the release job for a new tag in the original public repository can write a GitHub Release. It downloads the artifact from the same run and verifies the ZIP again. Chrome Web Store publication is separate.

## Release

1. In a release PR, align the versions in `package.json`, `package-lock.json`, `assets/manifest.json` and `assets/privacy.html`. Update both READMEs and add one non-empty `## X.Y.Z` section in `CHANGELOG.md`. Its contents become the release description.
2. Run `npm run privacy`, `npm run check` and `node tools/release-notes.mts`. Review the rendered text, install the ZIP in Chrome and verify the behavior. Merge the PR after the checks pass.
3. From a clean checkout, tag the merged commit in the upstream repository. The version must be new. Never move an existing release tag.

```sh
git switch main
git pull --ff-only origin main
tag="v$(node -p "require('./package.json').version")"
git tag -a "$tag" -m "Vprok $tag"
git push origin "refs/tags/$tag"
```

The tag must point to the result of a merged PR on `main`. Check the Actions run and the published ZIP and SHA-256 file on the Releases page. If publication fails, inspect the job log before retrying the failed run.
