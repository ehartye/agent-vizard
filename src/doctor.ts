// SPDX-License-Identifier: MPL-2.0
// Environment & capability probe for vizard doctor.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { CURATED_PRESETS, PALETTES, SCENES, STINGERS } from './catalog/scenes.ts';
import { probeFfmpeg, type FfmpegProbeResult } from './render/ffmpeg.ts';
import { CHROMIUM_LAUNCH_ARGS } from './render/headless-renderer.ts';

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export interface DoctorReport {
  ok: boolean;
  node: string;
  nodeSupported: boolean;
  ffmpeg: FfmpegProbeResult;
  browser: {
    ok: boolean;
    webgl: boolean;
    canvas2d: boolean;
    error?: string;
  };
  upstream: {
    ok: boolean;
    commit: string | null;
    filesVerified: number;
    mismatches: string[];
  };
  catalog: {
    scenes: number;
    palettes: number;
    stingers: number;
    presets: number;
  };
}

export function verifyUpstreamIntegrity(): DoctorReport['upstream'] {
  const manifestPath = join(PACKAGE_ROOT, 'vendor', 'vizardfm', 'UPSTREAM.json');
  if (!existsSync(manifestPath)) {
    return { ok: false, commit: null, filesVerified: 0, mismatches: ['Missing vendor/vizardfm/UPSTREAM.json'] };
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    commit: string;
    files: Record<string, { bytes: number; sha256: string }>;
  };
  const mismatches: string[] = [];
  let verified = 0;
  for (const [rel, meta] of Object.entries(manifest.files)) {
    const full = join(PACKAGE_ROOT, 'vendor', 'vizardfm', rel);
    if (!existsSync(full)) {
      mismatches.push(`Missing ${rel}`);
      continue;
    }
    const bytes = readFileSync(full);
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (hash !== meta.sha256 || bytes.byteLength !== meta.bytes) {
      mismatches.push(`Hash mismatch for ${rel}`);
    } else {
      verified++;
    }
  }
  return {
    ok: mismatches.length === 0 && verified > 0,
    commit: manifest.commit ?? null,
    filesVerified: verified,
    mismatches,
  };
}

export async function runDoctor(): Promise<DoctorReport> {
  const major = Number(process.versions.node.split('.')[0]);
  const nodeSupported = major >= 24;
  const ffmpeg = probeFfmpeg();
  const upstream = verifyUpstreamIntegrity();

  let browserRes: DoctorReport['browser'] = { ok: false, webgl: false, canvas2d: false };
  let browser = null;
  try {
    browser = await chromium.launch({ headless: true, args: CHROMIUM_LAUNCH_ARGS });
    const page = await browser.newPage();
    const caps = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 64;
      const ctx2d = c.getContext('2d');
      let canvas2d = false;
      if (ctx2d) {
        ctx2d.fillStyle = '#52f2c8';
        ctx2d.fillRect(0, 0, 64, 64);
        canvas2d = ctx2d.getImageData(8, 8, 1, 1).data[1] > 200;
      }
      const glCvs = document.createElement('canvas');
      const gl = glCvs.getContext('webgl');
      return { canvas2d, webgl: Boolean(gl) };
    });
    browserRes = { ok: caps.canvas2d, webgl: caps.webgl, canvas2d: caps.canvas2d };
  } catch (err) {
    browserRes = {
      ok: false,
      webgl: false,
      canvas2d: false,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    if (browser) await browser.close().catch(() => {});
  }

  return {
    ok: nodeSupported && ffmpeg.ok && browserRes.ok && upstream.ok,
    node: process.versions.node,
    nodeSupported,
    ffmpeg,
    browser: browserRes,
    upstream,
    catalog: {
      scenes: SCENES.length,
      palettes: PALETTES.length,
      stingers: STINGERS.length,
      presets: CURATED_PRESETS.length,
    },
  };
}
