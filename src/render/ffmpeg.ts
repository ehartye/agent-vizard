// SPDX-License-Identifier: MPL-2.0
// Resolve ffmpeg-static (or AGENT_VIZARD_FFMPEG) and probe supported encoders.

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import ffmpegStatic from 'ffmpeg-static';
import { VizardError } from '../errors.ts';

export interface FfmpegProbeResult {
  ok: boolean;
  path: string | null;
  version: string | null;
  encoders: {
    h264: boolean;
    aac: boolean;
    gif: boolean;
    vp9: boolean;
  };
  error?: string;
}

export function resolveFfmpegBinary(): string {
  const override = process.env.AGENT_VIZARD_FFMPEG?.trim();
  if (override) {
    if (!existsSync(override)) {
      throw new VizardError('E_FFMPEG', `AGENT_VIZARD_FFMPEG points to missing binary: ${override}`);
    }
    return override;
  }
  const bundled = typeof ffmpegStatic === 'string' ? ffmpegStatic : null;
  if (!bundled || !existsSync(bundled)) {
    throw new VizardError(
      'E_FFMPEG',
      'Bundled ffmpeg-static binary is missing. Run vizard-setup (node scripts/setup.js) to install dependencies.',
    );
  }
  return bundled;
}

export function probeFfmpeg(): FfmpegProbeResult {
  try {
    const bin = resolveFfmpegBinary();
    const verOut = execFileSync(bin, ['-version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const firstLine = verOut.split(/\r?\n/)[0]?.trim() ?? 'unknown';
    const encOut = execFileSync(bin, ['-encoders'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return {
      ok: true,
      path: bin,
      version: firstLine,
      encoders: {
        h264: /\blibx264\b/.test(encOut),
        aac: /\baac\b/.test(encOut),
        gif: /\bgif\b/.test(encOut),
        vp9: /\blibvpx-vp9\b/.test(encOut),
      },
    };
  } catch (err) {
    return {
      ok: false,
      path: null,
      version: null,
      encoders: { h264: false, aac: false, gif: false, vp9: false },
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
