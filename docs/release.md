# CI and releases

The [workflow](../.github/workflows/build.yml) separates verification from publication.

| Event | Result |
| --- | --- |
| Pull request to `main` | Required `build` check runs type checks, packaging, tests, notes extraction and checksum verification |
| Manual run | Same build checks. Publication stays disabled. |
| Merge into `main` | CodeQL runs independently. The extension build does not repeat. |
| New `vX.Y.Z` tag | Full build, tag validation and GitHub Release if all release checks pass |

The read-only build retains the ZIP, SHA-256 file and notes preview for 14 days. Only the release job can write a release. It runs in the original public repository and downloads the artifact from the same workflow run. Publishing to the Chrome Web Store is separate.

## Prepare a release PR

1. Choose an unused version. Align `package.json`, the root entries of `package-lock.json`, both version fields in `assets/manifest.json` and the version in `assets/privacy.html`.
2. Add exactly one non-empty `## X.Y.Z` section in [CHANGELOG.md](../CHANGELOG.md). Its body becomes the release description. Update user documentation when behavior changes.
3. Run the checks below. Inspect the notes and test the ZIP in Chrome using the [testing guide](testing.md).

```sh
npm run privacy
npm run check
node tools/release-notes.mts
version=$(node -p "require('./package.json').version")
(cd dist && shasum -a 256 -c "vprok-$version-chrome.zip.sha256")
```

## Publish after merge

Wait for a successful PR build and merge. From a clean upstream checkout, update `main` and confirm the displayed commit is the intended merge result.

```sh
git switch main
git pull --ff-only origin main
git log -1 --oneline
```

**Pushing the tag publishes the release.** Run this only after deciding to ship that commit.

```sh
version=$(node -p "require('./package.json').version")
git tag -a "v$version" -m "Vprok $version"
git push origin "refs/tags/v$version"
```

The tag must match the package version and resolve to the result of a merged PR on `main`. The release job checks repository identity and visibility, verifies the tag and commit, and compares the ZIP checksum again.

Check the [latest release](https://github.com/teezbeGood/vprok/releases/latest) for the correct notes, Chrome ZIP and matching SHA-256 file. If publication fails, inspect the job log and existing release assets before retrying. Never move a published tag.
