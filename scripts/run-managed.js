#!/usr/bin/env node
// SPDX-License-Identifier: MPL-2.0
// Launcher for agent-vizard skills: resolves the managed release outside the plugin cache and runs vizard.mjs.

import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveRuntime } from './managed-runtime.js';

const source = join(dirname(fileURLToPath(import.meta.url)), '..');

try {
  const runtime = resolveRuntime(source);
  const res = spawnSync(process.execPath, [runtime.cli, ...process.argv.slice(2)], {
    stdio: 'inherit',
  });
  if (res.error) throw res.error;
  process.exit(res.status ?? 1);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
