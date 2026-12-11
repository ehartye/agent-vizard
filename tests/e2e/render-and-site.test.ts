// SPDX-License-Identifier: MPL-2.0
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { describe, expect, it } from 'vitest';
import { runDoctor } from '../../src/doctor.ts';
import { resolveFfmpegBinary } from '../../src/render/ffmpeg.ts';
import { CHROMIUM_LAUNCH_ARGS, renderPlanToVideo } from '../../src/render/headless-renderer.ts';
import { parseVizardProject } from '../../src/schema/project.ts';
import { compileProjectTimeline } from '../../src/timeline/compile.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('E2E headless video, GLSL, contact sheet, and GitHub Pages showcase', () => {
  it('passes vizard doctor with ffmpeg encoders, Canvas 2D, and WebGL', async () => {
    const report = await runDoctor();
    expect(report.ok).toBe(true);
    expect(report.ffmpeg.encoders.h264).toBe(true);
    expect(report.ffmpeg.encoders.aac).toBe(true);
    expect(report.ffmpeg.encoders.gif).toBe(true);
    expect(report.browser.canvas2d).toBe(true);
    expect(report.browser.webgl).toBe(true);
  }, 30000);

  it('renders MP4 + contact sheet (Horizon World), GIF (Tek P31 Scope), and WebGL GLSL MP4', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agent-vizard-e2e-'));
    try {
      // 1. Horizon World MP4 + Contact Sheet (2s clamp for speed)
      const capy = parseVizardProject(
        JSON.parse(readFileSync(join(ROOT, 'templates', 'outrun-capybara.vizard.json'), 'utf8')),
      );
      const capyPlan = compileProjectTimeline(capy, { maxSeconds: 1.5 });
      const mp4Out = join(dir, 'capybara.mp4');
      const sheetOut = join(dir, 'capybara.sheet.png');
      const mp4Receipt = await renderPlanToVideo(capyPlan, {
        outputPath: mp4Out,
        contactSheetPath: sheetOut,
      });
      expect(mp4Receipt.bytes).toBeGreaterThan(5000);
      expect(readFileSync(mp4Out).subarray(4, 8).toString('ascii')).toBe('ftyp');
      expect(existsSync(sheetOut)).toBe(true);
      expect(statSync(sheetOut).size).toBeGreaterThan(5000);

      // 2. Tek P31 Scope -> looping GIF
      const scopeProj = parseVizardProject(
        JSON.parse(readFileSync(join(ROOT, 'templates', 'tek-lissajous-scope.vizard.json'), 'utf8')),
      );
      const scopePlan = compileProjectTimeline(scopeProj, { maxSeconds: 1.0 });
      const gifOut = join(dir, 'scope.gif');
      const gifReceipt = await renderPlanToVideo(scopePlan, { outputPath: gifOut });
      expect(gifReceipt.bytes).toBeGreaterThan(2000);
      expect(readFileSync(gifOut).subarray(0, 6).toString('ascii')).toBe('GIF89a');

      // 3. Custom GLSL Shader -> MP4
      const glslProj = parseVizardProject(
        JSON.parse(readFileSync(join(ROOT, 'templates', 'custom-neon-shader.vizard.json'), 'utf8')),
      );
      const glslPlan = compileProjectTimeline(glslProj, { maxSeconds: 1.0 });
      const glslOut = join(dir, 'shader.mp4');
      const glslReceipt = await renderPlanToVideo(glslPlan, { outputPath: glslOut });
      expect(glslReceipt.bytes).toBeGreaterThan(3000);
      expect(readFileSync(glslOut).subarray(4, 8).toString('ascii')).toBe('ftyp');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60000);

  it('composites agent-sprites layers around a placed viz rectangle (sprite-stage template)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agent-vizard-sprites-'));
    try {
      const templateDir = join(ROOT, 'templates', 'sprite-stage');
      const proj = parseVizardProject(JSON.parse(readFileSync(join(templateDir, 'window-wizard.vizard.json'), 'utf8')));
      const plan = compileProjectTimeline(proj, { baseDir: templateDir, maxSeconds: 1 });
      const out = join(dir, 'window.mp4');
      const stills = join(dir, 'stills');
      const receipt = await renderPlanToVideo(plan, { outputPath: out, stillsDir: stills, stillCount: 2 });
      expect(readFileSync(out).subarray(4, 8).toString('ascii')).toBe('ftyp');
      expect(receipt.stillsWritten?.length).toBe(2);
      // Decode the first still to RGBA and probe art pixels (scale 5): wall, window mullion, window opening.
      const raw = execFileSync(resolveFfmpegBinary(), ['-loglevel', 'error', '-i', receipt.stillsWritten![0], '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1']);
      const at = (ax: number, ay: number) => {
        const i = ((ay * 5 + 2) * plan.renderWidth + (ax * 5 + 2)) * 4;
        return [raw[i], raw[i + 1], raw[i + 2]];
      };
      expect(at(1, 1)).toEqual([0x3f, 0x3f, 0x74]); // stone wall from the sprite sheet
      expect(at(30, 25)).toEqual([0x8a, 0x6f, 0x30]); // mullion drawn above the viz
      expect(at(24, 30)).not.toEqual([0x3f, 0x3f, 0x74]); // the opening shows the vizard scene
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60000);

  it('builds and verifies the GitHub Pages showcase & embed module under /agent-vizard/ with zero errors', async () => {
    execFileSync(process.execPath, [join(ROOT, 'site', 'build.mjs')], { cwd: ROOT, stdio: 'pipe' });
    const distDir = join(ROOT, 'site', 'dist');
    const mime: Record<string, string> = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.png': 'image/png',
      '.mp3': 'audio/mpeg',
    };
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname === '/embed-test.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><body><div id="host"></div><script type="module">
          import { mountVizardStage } from '/agent-vizard/embed/vizard-stage.js';
          window.__mounted = mountVizardStage(document.getElementById('host'), { initialSceneId: 6 });
        </script></body>`);
        return;
      }
      const rel = url.pathname.replace(/^\/agent-vizard(?=\/|$)/, '') || '/';
      const file = rel === '/' ? 'index.html' : rel.slice(1);
      const full = resolve(distDir, file);
      if (!full.startsWith(distDir) || !existsSync(full)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': mime[extname(full)] ?? 'application/octet-stream' });
      createReadStream(full).pipe(res);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;

    const browser = await chromium.launch({ headless: true, args: CHROMIUM_LAUNCH_ARGS });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const errors: string[] = [];
      const failed404: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('response', (resp) => {
        if (resp.status() >= 400 && resp.url().startsWith(`http://127.0.0.1:${port}`)) {
          failed404.push(`${resp.status()} ${resp.url()}`);
        }
      });

      await page.goto(`http://127.0.0.1:${port}/agent-vizard/`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(250);
      await page.click('#btn-try-sprites');
      await page.waitForTimeout(250);
      expect(await page.textContent('#active-scene-readout')).toContain('Agent Sprites Stage');
      await page.click('.track-btn[data-track-id="neon-groovebox"]');
      await page.waitForTimeout(150);
      expect(await page.locator('a[href="https://ehartye.github.io/agent-sprites/"]').count()).toBeGreaterThan(0);
      expect(await page.locator('a[href="https://ehartye.github.io/agent-felucca/"]').count()).toBeGreaterThan(0);
      await page.click('#mode-hd');
      await page.click('.scene-btn:nth-child(10)'); // Custom GLSL Shader
      await page.click('#btn-compile-glsl');
      const glslStatus = await page.textContent('#glsl-status');
      expect(glslStatus).toContain('Compiled OK');

      // Test embed module in a standalone host page
      await page.goto(`http://127.0.0.1:${port}/embed-test.html`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(200);
      const hasEmbedCanvas = await page.locator('#host canvas').count();
      expect(hasEmbedCanvas).toBe(1);

      expect(errors).toEqual([]);
      expect(failed404).toEqual([]);
    } finally {
      await browser.close();
      await new Promise<void>((r) => server.close(() => r()));
    }
  }, 45000);
});
