// SPDX-License-Identifier: MPL-2.0
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { verifyUpstreamIntegrity } from '../src/doctor.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('upstream integrity, licensing, and public repo sanitization', () => {
  it('verifies all 14 vendored VizardFM files against UPSTREAM.json SHA-256 digests', () => {
    const res = verifyUpstreamIntegrity();
    expect(res.ok).toBe(true);
    expect(res.filesVerified).toBe(14);
    expect(res.mismatches).toEqual([]);
  });

  it('keeps package.json, package-lock.json, and plugin.json version and MPL-2.0 license aligned', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8'));
    const plugin = JSON.parse(readFileSync(join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8'));
    expect(pkg.license).toBe('MPL-2.0');
    expect(plugin.license).toBe('MPL-2.0');
    expect(pkg.version).toBe(plugin.version);
    expect(lock.version).toBe(pkg.version);
    expect(pkg.engines.node).toBe('>=24');
  });

  it('contains zero local machine paths or private vault references in tracked text files', () => {
    const forbidden = [
      new RegExp('C:\\\\' + 'Users\\\\', 'i'),
      new RegExp('\\.wiki-master-' + 'vault', 'i'),
    ];
    const skipDirs = new Set(['node_modules', '.git', 'dist', '.tmp']);
    const hits: string[] = [];

    function walk(dir: string) {
      for (const entry of readdirSync(dir)) {
        if (skipDirs.has(entry)) continue;
        const full = join(dir, entry);
        const st = statSync(full);
        if (st.isDirectory()) walk(full);
        else if (/\.(?:[cm]?[jt]s|json|md|html|css|yml|yaml)$/.test(entry)) {
          const text = readFileSync(full, 'utf8');
          for (const rx of forbidden) {
            if (rx.test(text)) hits.push(`${full} matched ${rx}`);
          }
        }
      }
    }
    walk(ROOT);
    expect(hits).toEqual([]);
  });
});
