#!/usr/bin/env node
// SPDX-License-Identifier: MPL-2.0
// Install, check, or prune the managed agent-vizard runtime outside the plugin cache.
// Usage: node scripts/setup.js [--check] [--json] [--link | --no-link] [--prune] [--dry-run]

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectInstallation, installRuntime, pruneReleases } from './managed-runtime.js';

const source = join(dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWED_FLAGS = new Set(['--check', '--json', '--link', '--no-link', '--prune', '--dry-run']);

try {
  const args = process.argv.slice(2);
  if (args.some((arg) => !ALLOWED_FLAGS.has(arg))) {
    throw new Error('Usage: node scripts/setup.js [--check] [--json] [--link | --no-link] [--prune] [--dry-run]');
  }
  if (args.includes('--link') && args.includes('--no-link')) {
    throw new Error('Cannot pass both --link and --no-link');
  }
  const jsonCompact = args.includes('--json');

  if (args.includes('--prune')) {
    const res = pruneReleases(source, { dryRun: args.includes('--dry-run') });
    console.log(JSON.stringify(res, null, jsonCompact ? undefined : 2));
    process.exit(0);
  }

  const checkOnly = args.includes('--check');
  const linkOpt = args.includes('--link') ? true : args.includes('--no-link') ? false : false;

  let linkWarning;
  if (!checkOnly) {
    const installed = installRuntime(source, { link: linkOpt });
    linkWarning = installed.linkWarning;
  }
  const report = inspectInstallation(source);
  if (linkWarning) report.linkWarning = linkWarning;
  report.node = process.versions.node;
  console.log(JSON.stringify(report, null, jsonCompact ? undefined : 2));
  if (!report.ok) process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ ok: false, error: error.message }));
  }
  process.exitCode = 1;
}
