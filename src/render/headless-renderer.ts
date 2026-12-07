// SPDX-License-Identifier: MPL-2.0
// Deterministic stepped headless Chromium + ffmpeg-static renderer for .mp4, .gif, .webm, stills, and contact sheets.

import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { PALETTES, SCENES } from '../catalog/scenes.ts';
import { writeStereoPcm16Wav } from '../audio/wav.ts';
import { VizardError } from '../errors.ts';
import type { CompiledRenderPlan } from '../timeline/compile.ts';
import { resolveFfmpegBinary } from './ffmpeg.ts';

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const VENDOR_BBS_ROOT = join(PACKAGE_ROOT, 'vendor', 'vizardfm', 'bbs', 'src');

export type OutputVideoFormat = 'mp4' | 'gif' | 'webm';

export interface RenderVideoOptions {
  outputPath: string;
  contactSheetPath?: string;
  stillsDir?: string;
  stillCount?: number;
}

export interface RenderReceipt {
  schema: 'vizard/render-receipt@1';
  title: string;
  outputPath: string;
  format: OutputVideoFormat;
  bytes: number;
  telemetrySha256: string;
  frameCount: number;
  fps: number;
  durationSec: number;
  renderSize: { width: number; height: number };
  outputSize: { width: number; height: number };
  bpm: number;
  detectedBpm: number;
  scenesUsed: string[];
  palettesUsed: string[];
  contactSheetPath?: string;
  stillsWritten?: string[];
}

export const CHROMIUM_LAUNCH_ARGS = [
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist',
  '--no-sandbox',
];

function detectFormat(outputPath: string): OutputVideoFormat {
  const ext = extname(outputPath).toLowerCase();
  if (ext === '.mp4') return 'mp4';
  if (ext === '.gif') return 'gif';
  if (ext === '.webm') return 'webm';
  throw new VizardError('E_ARGS', `Unsupported output extension "${ext}". Supported: .mp4, .gif, .webm`);
}

function buildFfmpegArgs(
  format: OutputVideoFormat,
  plan: CompiledRenderPlan,
  wavPath: string,
  outputPath: string,
): string[] {
  const needsScale =
    plan.outputWidth !== plan.renderWidth || plan.outputHeight !== plan.renderHeight;
  const scaleFilter = needsScale
    ? `scale=${plan.outputWidth}:${plan.outputHeight}:flags=${plan.upscaleFilter}`
    : '';

  const baseInput = [
    '-y',
    '-loglevel',
    'error',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgba',
    '-s',
    `${plan.renderWidth}x${plan.renderHeight}`,
    '-r',
    String(plan.fps),
    '-i',
    'pipe:0',
  ];

  if (format === 'gif') {
    const prefix = scaleFilter ? `${scaleFilter},` : '';
    return [
      ...baseInput,
      '-vf',
      `${prefix}split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3`,
      '-loop',
      '0',
      outputPath,
    ];
  }

  const audioInput = ['-i', wavPath];
  const vfArgs = scaleFilter ? ['-vf', scaleFilter] : [];

  if (format === 'webm') {
    return [
      ...baseInput,
      ...audioInput,
      ...vfArgs,
      '-c:v',
      'libvpx-vp9',
      '-b:v',
      '0',
      '-crf',
      '28',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'libopus',
      '-b:a',
      '160k',
      '-shortest',
      outputPath,
    ];
  }

  // Default: H.264 + AAC MP4
  return [
    ...baseInput,
    ...audioInput,
    ...vfArgs,
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-movflags',
    '+faststart',
    '-shortest',
    outputPath,
  ];
}

function buildHarnessHtml(plan: CompiledRenderPlan): string {
  const sceneNamesJson = JSON.stringify(SCENES.map((s) => s.name));
  const paletteNamesJson = JSON.stringify(PALETTES.map((p) => p.name));
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>agent-vizard render harness</title></head>
<body style="margin:0;background:#000;overflow:hidden;">
<canvas id="viz-canvas" width="${plan.renderWidth}" height="${plan.renderHeight}"></canvas>
<script type="module">
import { VizEngine } from '/vendor/renderer.js';

const SCENE_NAMES = ${sceneNamesJson};
const PALETTE_NAMES = ${paletteNamesJson};

function installDeterministicClockAndRng(seed) {
  let a = seed >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let virtualNowMs = 0;
  performance.now = () => virtualNowMs;
  return (ms) => { virtualNowMs = ms; };
}

window.__vizardRenderAll = async function(config) {
  const { frames, fps, seed, width, height, customGlsl, title, contactIndices, stillIndices } = config;
  const setNowMs = installDeterministicClockAndRng(seed);
  const canvas = document.getElementById('viz-canvas');
  canvas.width = width;
  canvas.height = height;

  const engine = new VizEngine(canvas);
  engine.dprCap = 1;
  canvas.width = width;
  canvas.height = height;
  engine.glCanvas.width = width;
  engine.glCanvas.height = height;

  const usesGlsl = frames.some((f) => f.sceneId === 9);
  if (usesGlsl) {
    const ok = engine.compileCustomShader(customGlsl);
    if (!ok) {
      throw new Error('Custom GLSL shader compile failed: ' + (engine.glError || 'unknown error'));
    }
  }

  const contactSet = new Map();
  contactIndices.forEach((fi, idx) => contactSet.set(fi, idx));
  const stillSet = new Set(stillIndices);

  // Prepare contact sheet canvas (4 columns x rows)
  let sheetCvs = null;
  let sheetCtx = null;
  const cols = Math.min(4, Math.max(1, contactIndices.length));
  const rows = Math.ceil(contactIndices.length / cols);
  const tileW = 280;
  const tileH = Math.max(120, Math.round((tileW * height) / width));
  const labelH = 34;
  const pad = 10;
  const headerH = 40;
  if (contactIndices.length > 0) {
    sheetCvs = document.createElement('canvas');
    sheetCvs.width = cols * (tileW + pad) + pad;
    sheetCvs.height = headerH + rows * (tileH + labelH + pad) + pad;
    sheetCtx = sheetCvs.getContext('2d');
    sheetCtx.fillStyle = '#12161c';
    sheetCtx.fillRect(0, 0, sheetCvs.width, sheetCvs.height);
    sheetCtx.fillStyle = '#52f2c8';
    sheetCtx.font = 'bold 14px monospace';
    sheetCtx.fillText('AGENT-VIZARD CONTACT SHEET  |  ' + title + '  |  ' + width + 'x' + height + ' @ ' + fps + 'fps', pad, 25);
  }

  const frameBytes = width * height * 4;
  const maxBatchBytes = 12 * 1024 * 1024;
  const batchFrames = Math.max(1, Math.min(24, Math.floor(maxBatchBytes / frameBytes)));
  const batchBuf = new Uint8Array(batchFrames * frameBytes);
  let batchCount = 0;

  async function flushBatch() {
    if (batchCount === 0) return;
    const view = batchBuf.subarray(0, batchCount * frameBytes);
    const res = await fetch('/frames-chunk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: view,
    });
    if (!res.ok) throw new Error('Frame chunk upload failed: HTTP ' + res.status);
    batchCount = 0;
  }

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    setNowMs((i * 1000) / fps);
    const state = {
      bands: Uint8Array.from(f.bands),
      rms: f.rms,
      beatPulse: f.beatPulse,
      sceneId: f.sceneId,
      paletteId: f.paletteId,
      params: f.params,
      flags: f.flags,
      stingers: f.stingers,
      masterGain: f.masterGain,
      bpm: f.bpm,
    };
    engine.render(state, i / fps);

    const imgData = engine.ctx.getImageData(0, 0, width, height).data;
    batchBuf.set(imgData, batchCount * frameBytes);
    batchCount++;
    if (batchCount >= batchFrames) {
      await flushBatch();
    }

    if (sheetCtx && contactSet.has(i)) {
      const slot = contactSet.get(i);
      const col = slot % cols;
      const row = Math.floor(slot / cols);
      const tx = pad + col * (tileW + pad);
      const ty = headerH + pad + row * (tileH + labelH + pad);
      sheetCtx.fillStyle = '#1b212a';
      sheetCtx.fillRect(tx - 1, ty - 1, tileW + 2, tileH + labelH + 2);
      sheetCtx.imageSmoothingEnabled = width > 240;
      sheetCtx.drawImage(canvas, 0, 0, width, height, tx, ty, tileW, tileH);
      sheetCtx.fillStyle = '#e8eef5';
      sheetCtx.font = '11px monospace';
      const ts = (i / fps).toFixed(2) + 's';
      const sc = SCENE_NAMES[f.sceneId] || ('Scene ' + f.sceneId);
      const pal = PALETTE_NAMES[f.paletteId] || ('Pal ' + f.paletteId);
      sheetCtx.fillText(ts + '  ' + sc, tx + 6, ty + tileH + 14);
      sheetCtx.fillStyle = '#93a1b5';
      sheetCtx.fillText(pal + '  RMS:' + f.rms + '  BEAT:' + f.beatPulse, tx + 6, ty + tileH + 28);
    }

    if (stillSet.has(i)) {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      const res = await fetch('/still/' + i, {
        method: 'POST',
        headers: { 'Content-Type': 'image/png' },
        body: blob,
      });
      if (!res.ok) throw new Error('Still upload failed: HTTP ' + res.status);
    }
  }

  await flushBatch();

  if (sheetCvs) {
    const blob = await new Promise((resolve) => sheetCvs.toBlob(resolve, 'image/png'));
    const res = await fetch('/contact-sheet', {
      method: 'POST',
      headers: { 'Content-Type': 'image/png' },
      body: blob,
    });
    if (!res.ok) throw new Error('Contact sheet upload failed: HTTP ' + res.status);
  }

  return { renderedFrames: frames.length };
};
</script>
</body>
</html>`;
}

function pickEvenlySpacedIndices(total: number, count: number): number[] {
  if (total <= 0 || count <= 0) return [];
  const n = Math.min(total, count);
  if (n === 1) return [0];
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    out.push(Math.min(total - 1, Math.round((i * (total - 1)) / (n - 1))));
  }
  return [...new Set(out)];
}

function readBodyBuffer(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolveBuf, rejectBuf) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolveBuf(Buffer.concat(chunks)));
    req.on('error', rejectBuf);
  });
}

export async function renderPlanToVideo(
  plan: CompiledRenderPlan,
  opts: RenderVideoOptions,
): Promise<RenderReceipt> {
  const outputPath = resolve(opts.outputPath);
  const format = detectFormat(outputPath);
  const ffmpegBin = resolveFfmpegBinary();

  mkdirSync(dirname(outputPath), { recursive: true });
  const contactSheetPath = opts.contactSheetPath ? resolve(opts.contactSheetPath) : undefined;
  if (contactSheetPath) mkdirSync(dirname(contactSheetPath), { recursive: true });
  const stillsDir = opts.stillsDir ? resolve(opts.stillsDir) : undefined;
  if (stillsDir) mkdirSync(stillsDir, { recursive: true });

  let tempDir: string | null = null;
  let audioWavPath = plan.wavPath;
  if (!audioWavPath) {
    tempDir = mkdtempSync(join(tmpdir(), 'agent-vizard-wav-'));
    audioWavPath = join(tempDir, 'synthetic.wav');
    if (plan.syntheticAudio) {
      writeStereoPcm16Wav(
        audioWavPath,
        plan.syntheticAudio.left,
        plan.syntheticAudio.right,
        plan.syntheticAudio.sampleRate,
      );
    } else {
      const silent = new Float32Array(Math.max(1, Math.round(plan.summary.durationSec * 48000)));
      writeStereoPcm16Wav(audioWavPath, silent, silent, 48000);
    }
  }

  const ffmpegArgs = buildFfmpegArgs(format, plan, audioWavPath, outputPath);
  let ffmpegProc: ChildProcess | null = null;
  let ffmpegStderr = '';
  let ffmpegExitPromise: Promise<void> | null = null;

  const stillsWritten: string[] = [];
  const harnessHtml = buildHarnessHtml(plan);

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/harness.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(harnessHtml);
        return;
      }
      if (req.method === 'GET' && url.pathname.startsWith('/vendor/')) {
        const rel = url.pathname.slice('/vendor/'.length);
        if (rel.includes('..') || rel.includes('\\')) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        const full = resolve(VENDOR_BBS_ROOT, rel);
        if (!full.startsWith(VENDOR_BBS_ROOT + sep) || !statSync(full, { throwIfNoEntry: false })?.isFile()) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        const body = readFileSync(full, 'utf8');
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(body);
        return;
      }
      if (req.method === 'POST' && url.pathname === '/frames-chunk') {
        const body = await readBodyBuffer(req);
        if (!ffmpegProc?.stdin || ffmpegProc.stdin.destroyed) {
          res.writeHead(500);
          res.end('ffmpeg stdin closed');
          return;
        }
        if (!ffmpegProc.stdin.write(body)) {
          await new Promise<void>((resolveDrain, rejectDrain) => {
            ffmpegProc!.stdin!.once('drain', resolveDrain);
            ffmpegProc!.stdin!.once('error', rejectDrain);
          });
        }
        res.writeHead(200);
        res.end('ok');
        return;
      }
      if (req.method === 'POST' && url.pathname === '/contact-sheet' && contactSheetPath) {
        const body = await readBodyBuffer(req);
        writeFileSync(contactSheetPath, body);
        res.writeHead(200);
        res.end('ok');
        return;
      }
      if (req.method === 'POST' && url.pathname.startsWith('/still/') && stillsDir) {
        const idx = url.pathname.slice('/still/'.length).replace(/[^0-9]/g, '');
        const body = await readBodyBuffer(req);
        const dest = join(stillsDir, `frame-${idx.padStart(5, '0')}.png`);
        writeFileSync(dest, body);
        stillsWritten.push(dest);
        res.writeHead(200);
        res.end('ok');
        return;
      }
      res.writeHead(404);
      res.end('Not found');
    } catch (err) {
      res.writeHead(500);
      res.end(err instanceof Error ? err.message : String(err));
    }
  });

  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  let browser = null;
  try {
    ffmpegProc = spawn(ffmpegBin, ffmpegArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
    ffmpegProc.stderr?.on('data', (d: Buffer) => {
      ffmpegStderr += d.toString('utf8');
    });
    ffmpegExitPromise = new Promise<void>((resolveExit, rejectExit) => {
      ffmpegProc!.once('error', rejectExit);
      ffmpegProc!.once('close', (code) => {
        if (code === 0) resolveExit();
        else rejectExit(new VizardError('E_FFMPEG', `ffmpeg exited with code ${code}: ${ffmpegStderr.trim()}`));
      });
    });

    browser = await chromium.launch({ headless: true, args: CHROMIUM_LAUNCH_ARGS });
    const page = await browser.newPage({
      viewport: { width: Math.max(320, plan.renderWidth), height: Math.max(320, plan.renderHeight) },
    });

    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(`http://127.0.0.1:${port}/harness.html`, { waitUntil: 'load' });

    const contactIndices = contactSheetPath ? pickEvenlySpacedIndices(plan.frames.length, 12) : [];
    const stillIndices = stillsDir ? pickEvenlySpacedIndices(plan.frames.length, opts.stillCount ?? 6) : [];

    await page.evaluate(
      async (cfg) => {
        // @ts-expect-error injected on window in harness.html
        return await window.__vizardRenderAll(cfg);
      },
      {
        frames: plan.frames,
        fps: plan.fps,
        seed: plan.seed,
        width: plan.renderWidth,
        height: plan.renderHeight,
        customGlsl: plan.customGlsl,
        title: plan.title,
        contactIndices,
        stillIndices,
      },
    );

    if (pageErrors.length > 0) {
      throw new VizardError('E_RENDER', `Browser render errors: ${pageErrors.join('; ')}`);
    }

    ffmpegProc.stdin?.end();
    await ffmpegExitPromise;

    const bytes = statSync(outputPath).size;
    const receipt: RenderReceipt = {
      schema: 'vizard/render-receipt@1',
      title: plan.title,
      outputPath,
      format,
      bytes,
      telemetrySha256: plan.telemetrySha256,
      frameCount: plan.frames.length,
      fps: plan.fps,
      durationSec: Math.round((plan.frames.length / plan.fps) * 1000) / 1000,
      renderSize: { width: plan.renderWidth, height: plan.renderHeight },
      outputSize: { width: plan.outputWidth, height: plan.outputHeight },
      bpm: plan.bpm,
      detectedBpm: plan.summary.detectedBpm,
      scenesUsed: plan.scenesUsed,
      palettesUsed: plan.palettesUsed,
      ...(contactSheetPath ? { contactSheetPath } : {}),
      ...(stillsDir ? { stillsWritten } : {}),
    };
    writeFileSync(`${outputPath}.meta.json`, JSON.stringify(receipt, null, 2) + '\n', 'utf8');
    return receipt;
  } catch (err) {
    ffmpegExitPromise?.catch(() => {});
    if (ffmpegProc && ffmpegProc.exitCode === null) {
      try {
        ffmpegProc.kill('SIGKILL');
      } catch {
        // Ignore
      }
    }
    throw err;
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  }
}
