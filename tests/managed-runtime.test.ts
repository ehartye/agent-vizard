// SPDX-License-Identifier: MPL-2.0
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { describeSource, inspectInstallation } from '../scripts/managed-runtime.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('managed runtime descriptor and isolation', () => {
  it('computes a deterministic source fingerprint for agent-vizard', () => {
    const a = describeSource(ROOT);
    const b = describeSource(ROOT);
    expect(a.name).toBe('agent-vizard');
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(a.files.length).toBeGreaterThan(20);
  });

  it('refuses installing managed runtime inside the repo checkout', () => {
    expect(() => inspectInstallation(ROOT, { home: resolve(ROOT, '.tmp-inside') })).toThrow(/outside/i);
  });
});
