---
name: vizard-setup
description: Install, check, repair, and prune the managed agent-vizard runtime (Node 24+, ffmpeg-static, headless Chromium) outside the plugin cache.
when_to_use: Use before the first agent-vizard command in a session, after a plugin update, or when vizard reports a missing managed CLI, missing ffmpeg binary, or missing Chromium.
---

# agent-vizard setup

The plugin cache is a bare checkout without `node_modules`. Setup copies runtime files into `~/.agent-vizard/releases/<version-hash-platform>`, installs lockfile dependencies (including `ffmpeg-static`), installs Playwright Chromium, and writes a verified receipt. Node.js 24+ is required.

Resolve `<plugin-root>` from this file: two directories above `vizard-setup/`. Always quote absolute paths.

## Steps

1. Check current installation:
   ```sh
   node "<plugin-root>/scripts/setup.js" --check --json
   ```
2. If `ok` is `false`, install:
   ```sh
   node "<plugin-root>/scripts/setup.js" --json
   ```
3. Verify capabilities with `vizard doctor`:
   ```sh
   node "<plugin-root>/scripts/run-managed.js" doctor --json
   ```
   Require `ok: true`, `nodeSupported: true`, `ffmpeg.ok: true`, `browser.ok: true`, and `upstream.ok: true`.
4. To reclaim disk space from older releases after an update, run:
   ```sh
   node "<plugin-root>/scripts/setup.js" --prune --dry-run
   node "<plugin-root>/scripts/setup.js" --prune
   ```

Environment overrides:
- `AGENT_VIZARD_HOME`: move the managed install directory (default `~/.agent-vizard`).
- `AGENT_VIZARD_FFMPEG`: override the `ffmpeg` binary path.
