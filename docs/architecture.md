# How Vprok buffers a video

The extension uses three execution contexts. The page can see the player, the isolated monitor can contact the extension, and the service worker controls access and shared resources.

## Connecting a player

1. The popup in [access.ts](../src/universal/access.ts) offers one-time access or a remembered connection. [worker.ts](../src/universal/worker.ts) manages registrations and checks access to embedded players against the parent site and frame.
2. Each eligible frame runs an isolated [monitor](../src/core/monitor.ts). It selects a visible video and reports its priority to the [scheduler](../src/core/scheduler.ts). One frame per tab can control playback settings. The scheduler divides a shared budget across tabs.
3. The [page script](../src/core/player.ts) receives settings for the selected video. [Media adapters](../src/adapters/media.ts) identify the actual instance. Shaka and dash.js expose buffer settings. Direct files use a preload hint. Compatible hls.js instances also expose a fragment loader.
4. The monitor validates the report before the [popup](../src/ui/popup.ts) presents it. The playback counter combines the player's current buffered range with consecutive cached fragments. A gap ends the count.

## Following one HLS fragment

In **To end** mode the player gets a two-minute target. The extra queue starts at the end of the current buffered range. It makes one low-priority request at a time and yields when playback needs bandwidth. It skips unsupported sources, including encrypted segments and byte ranges.

A request from the player can join an in-flight transfer or read an existing entry. The key includes level, sequence number and URL. The loader hands the player a copy because the player can transfer and detach its buffer. Complete foreground responses can also enter the cache when space permits.

Seeking moves the read position. Previously downloaded segments remain available within the budget. When space runs low, the queue first reclaims the oldest segments behind playback, then data already buffered by the player. A smaller budget can also evict the far end of the queue. An incompatible playlist starts a new session.

## Where bytes live

In hybrid mode, nearby segments occupy up to 64 MiB of RAM per queue. [spill.ts](../src/core/spill.ts) and [preferences.ts](../src/core/preferences.ts) pass numeric IDs and binary data through the elected frame's port. The [disk worker](../src/universal/disk.ts) owns a temporary directory per connection in the extension's origin-private file system (OPFS). The page cannot choose a filesystem path.

A failed disk read falls back to the site's loader. RAM-only mode and incognito skip disk storage. Disconnecting a port releases its files. Startup cleanup removes leftovers from interrupted sessions.

## Build and local reload

[package.mts](../tools/package.mts) packages an explicit list of files and writes `build.json` last. The build ID identifies content changes even at the same version. Per-file checksums let the [updater](../src/core/update.ts) detect incomplete copies. They do not authenticate the publisher.

The updater reads the unpacked extension directory. It defers reload while playback or cached data is active. [session.ts](../src/core/session.ts) coordinates isolated scripts during reconnection. An open page may retain its original MAIN-world code until navigation.

[Testing](testing.md) · [CI and releases](release.md)
