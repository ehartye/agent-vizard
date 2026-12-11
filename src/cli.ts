// SPDX-License-Identifier: MPL-2.0
// Commander CLI entrypoint for agent-vizard (`vizard`).

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import { analyzeMonoAudio } from './audio/analyzer.ts';
import { readWavFile } from './audio/wav.ts';
import {
  CURATED_PRESETS,
  PALETTES,
  SCENES,
  STINGERS,
  resolvePreset,
  resolveScene,
} from './catalog/scenes.ts';
import { runDoctor } from './doctor.ts';
import { VizardError } from './errors.ts';
import { startPreviewServer } from './preview/server.ts';
import { renderPlanToVideo } from './render/headless-renderer.ts';
import { CANVAS_PRESETS, parseVizardProject, type CanvasPresetName, type VizardProject } from './schema/project.ts';
import { writePresetSysex } from './sysex/export.ts';
import { compileProjectTimeline } from './timeline/compile.ts';

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(resolve(PACKAGE_ROOT, 'package.json'), 'utf8')) as { version: string };

function printJson(data: unknown): void {
  process.stdout.write(JSON.stringify(data, null, 2) + '\n');
}

function loadProjectFile(filePath: string): { project: VizardProject; absPath: string } {
  const absPath = resolve(filePath);
  if (!existsSync(absPath)) {
    throw new VizardError('E_NOT_FOUND', `Project file not found: ${absPath}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(absPath, 'utf8'));
  } catch (err) {
    throw new VizardError('E_SCHEMA', `Failed to parse JSON in ${absPath}: ${(err as Error).message}`);
  }
  return { project: parseVizardProject(raw), absPath };
}

export function createCli(): Command {
  const program = new Command();
  program
    .name('vizard')
    .description('MPL-2.0 audio-reactive visual synthesizer, 9-scene music-video/GIF renderer, GLSL stage, and hardware VJ tool')
    .version(pkg.version);

  program
    .command('doctor')
    .description('Verify Node 24+, ffmpeg-static encoders, headless Chromium Canvas/WebGL, and upstream VizardFM integrity')
    .option('--json', 'Output machine-readable JSON')
    .action(async (opts: { json?: boolean }) => {
      const report = await runDoctor();
      if (opts.json) {
        printJson(report);
      } else {
        console.log(`agent-vizard doctor: ${report.ok ? 'OK' : 'FAILED'}`);
        console.log(`  node:     ${report.node} (${report.nodeSupported ? 'ok' : 'need >=24'})`);
        console.log(`  ffmpeg:   ${report.ffmpeg.ok ? report.ffmpeg.version : report.ffmpeg.error}`);
        console.log(`  encoders: h264=${report.ffmpeg.encoders.h264} aac=${report.ffmpeg.encoders.aac} gif=${report.ffmpeg.encoders.gif} vp9=${report.ffmpeg.encoders.vp9}`);
        console.log(`  browser:  canvas2d=${report.browser.canvas2d} webgl=${report.browser.webgl}${report.browser.error ? ` (${report.browser.error})` : ''}`);
        console.log(`  upstream: ${report.upstream.ok ? `${report.upstream.filesVerified} files verified @ ${report.upstream.commit?.slice(0, 12)}` : report.upstream.mismatches.join(', ')}`);
      }
      if (!report.ok) process.exitCode = 1;
    });

  program
    .command('scenes')
    .description('List all 10 visual scenes, parameter labels, and discrete world-layer options')
    .option('--scene <nameOrId>', 'Inspect one specific scene')
    .option('--json', 'Output JSON')
    .action((opts: { scene?: string; json?: boolean }) => {
      const list = opts.scene ? [resolveScene(opts.scene)] : [...SCENES];
      if (opts.json) {
        printJson(opts.scene ? list[0] : list);
        return;
      }
      for (const s of list) {
        console.log(`${s.id}: ${s.name} (${s.slug})`);
        console.log(`   params: ${s.paramLabels.join(', ')}`);
        for (const [k, vals] of Object.entries(s.discreteOptions)) {
          console.log(`   ${s.paramLabels[Number(k)]}: ${vals.join(' | ')}`);
        }
      }
    });

  program
    .command('palettes')
    .description('List all 28 built-in retro-phosphor and neon palettes')
    .option('--json', 'Output JSON')
    .action((opts: { json?: boolean }) => {
      if (opts.json) {
        printJson(PALETTES);
        return;
      }
      for (const p of PALETTES) {
        console.log(`${String(p.id).padStart(2, ' ')}: ${p.name} (${p.slug})${p.hasWorld ? ' [world]' : ''}`);
      }
    });

  program
    .command('presets')
    .description('List all curated and VizardFM factory presets')
    .option('--json', 'Output JSON')
    .action((opts: { json?: boolean }) => {
      if (opts.json) {
        printJson(CURATED_PRESETS);
        return;
      }
      for (const p of CURATED_PRESETS) {
        console.log(`- ${p.name} (${p.slug}): ${p.sceneName} / ${p.paletteName} — ${p.description}`);
      }
    });

  program
    .command('stingers')
    .description('List all 15 momentary VJ stingers')
    .option('--json', 'Output JSON')
    .action((opts: { json?: boolean }) => {
      if (opts.json) {
        printJson(STINGERS);
        return;
      }
      for (const s of STINGERS) {
        console.log(`${String(s.bit).padStart(2, ' ')}: ${s.name} (${s.slug}) [key=${s.key}, note=${s.note}]`);
      }
    });

  program
    .command('init <outFile>')
    .description('Scaffold a ready-to-render vizard/project@1 JSON file')
    .option('--preset <name>', 'Starter preset name', 'Outrun Cruise')
    .option('--wav <path>', 'Path to input WAV audio file')
    .option('--felucca-meta <path>', 'Optional agent-felucca .meta.json or .pattern.json for BPM sync')
    .option('--canvas <preset>', 'Canvas preset (fm1, fm1-4x, square-hd, 720p, 1080p, vertical-hd)', '720p')
    .option('--fps <fps>', 'Frame rate (24, 30, 60)', '60')
    .option('--force', 'Overwrite existing file')
    .option('--json', 'Output JSON')
    .action(
      (
        outFile: string,
        opts: {
          preset: string;
          wav?: string;
          feluccaMeta?: string;
          canvas: string;
          fps: string;
          force?: boolean;
          json?: boolean;
        },
      ) => {
        const dest = resolve(outFile);
        if (existsSync(dest) && !opts.force) {
          throw new VizardError('E_CONFLICT', `File already exists: ${dest} (use --force to overwrite)`);
        }
        const preset = resolvePreset(opts.preset);
        if (!(opts.canvas in CANVAS_PRESETS)) {
          throw new VizardError('E_ARGS', `Unknown canvas preset "${opts.canvas}". Valid: ${Object.keys(CANVAS_PRESETS).join(', ')}`);
        }
        const fps = Number(opts.fps);
        if (fps !== 24 && fps !== 30 && fps !== 60) {
          throw new VizardError('E_ARGS', `Invalid --fps ${opts.fps} (expected 24, 30, or 60)`);
        }
        const project: VizardProject = {
          schema: 'vizard/project@1',
          title: preset.name,
          audio: opts.wav
            ? {
                wav: opts.wav,
                ...(opts.feluccaMeta ? { feluccaMeta: opts.feluccaMeta } : {}),
                masterGain: 1.0,
              }
            : {
                synthetic: { pattern: 'four-on-the-floor', bpm: 120, durationSec: 8 },
                masterGain: 1.0,
              },
          canvas: {
            preset: opts.canvas as CanvasPresetName,
            fps,
            seed: 1337,
          },
          patch: {
            preset: preset.name,
          },
          timeline: [
            { bar: 2, beat: 1, palette: 'Miami Vice' },
            { bar: 3, beat: 1, stingers: ['RGB'], stingerDurationBeats: 0.5 },
          ],
        };
        writeFileSync(dest, JSON.stringify(project, null, 2) + '\n', 'utf8');
        if (opts.json) printJson({ ok: true, path: dest, preset: preset.name });
        else console.log(`Wrote ${dest} (preset: ${preset.name})`);
      },
    );

  program
    .command('validate <projectFile>')
    .description('Validate a vizard/project@1 JSON file and compile its frame timeline')
    .option('--wav <path>', 'Override WAV audio path')
    .option('--json', 'Output JSON')
    .action((projectFile: string, opts: { wav?: string; json?: boolean }) => {
      const { project, absPath } = loadProjectFile(projectFile);
      const plan = compileProjectTimeline(project, {
        baseDir: dirname(absPath),
        wavOverride: opts.wav,
      });
      const out = {
        ok: true,
        path: absPath,
        title: plan.title,
        frameCount: plan.frames.length,
        fps: plan.fps,
        durationSec: plan.summary.durationSec,
        bpm: plan.bpm,
        detectedBpm: plan.summary.detectedBpm,
        renderSize: { width: plan.renderWidth, height: plan.renderHeight },
        outputSize: { width: plan.outputWidth, height: plan.outputHeight },
        scenesUsed: plan.scenesUsed,
        palettesUsed: plan.palettesUsed,
        telemetrySha256: plan.telemetrySha256,
        ...(plan.stage ? { stage: plan.stage } : {}),
        ...(plan.sprites
          ? {
              sprites: plan.sprites.map((l) => ({
                id: l.id,
                atlasFrames: l.frames.length,
                scale: l.scale,
                layer: l.layer,
                lit: l.light !== null,
              })),
            }
          : {}),
      };
      if (opts.json) printJson(out);
      else console.log(`Valid: ${plan.title} (${plan.frames.length} frames @ ${plan.fps}fps, ${plan.scenesUsed.join(', ')})`);
    });

  program
    .command('analyze <wavFile>')
    .description('Run VizardFM 16-band logarithmic FFT, RMS, beat-onset, and Auto-BPM analysis on a WAV file')
    .option('--fps <fps>', 'Analysis frame rate', '60')
    .option('--out <jsonPath>', 'Write full per-frame telemetry JSON to disk')
    .option('--json', 'Output summary JSON')
    .action((wavFile: string, opts: { fps: string; out?: string; json?: boolean }) => {
      const absWav = resolve(wavFile);
      if (!existsSync(absWav)) throw new VizardError('E_NOT_FOUND', `WAV file not found: ${absWav}`);
      const fps = Number(opts.fps);
      if (!Number.isFinite(fps) || fps < 1 || fps > 120) {
        throw new VizardError('E_ARGS', `Invalid --fps ${opts.fps}`);
      }
      const decoded = readWavFile(absWav);
      const { frames, summary } = analyzeMonoAudio(decoded.mono, decoded.sampleRate, { fps });
      if (opts.out) {
        writeFileSync(resolve(opts.out), JSON.stringify({ summary, frames }, null, 2) + '\n', 'utf8');
      }
      if (opts.json) {
        printJson(summary);
      } else {
        console.log(`Analyzed ${absWav}: ${summary.durationSec}s @ ${summary.sampleRate} Hz`);
        console.log(`  BPM: ${summary.detectedBpm} (locked=${summary.bpmLocked}, confidence=${summary.bpmConfidence})`);
        console.log(`  RMS: peak=${summary.peakRmsDb} dBFS, mean=${summary.meanRmsDb} dBFS, beats=${summary.beatHits}`);
      }
    });

  program
    .command('render <projectFile>')
    .description('Render a vizard/project@1 file to deterministic .mp4, .gif, or .webm (+ optional contact sheet)')
    .requiredOption('-o, --out <outputPath>', 'Output video file (.mp4, .gif, or .webm)')
    .option('--wav <path>', 'Override input WAV audio path')
    .option('--canvas <preset>', 'Override canvas preset (fm1, fm1-4x, square-hd, 720p, 1080p, vertical-hd)')
    .option('--contact-sheet <pngPath>', 'Write a labeled 4-column visual contact sheet PNG')
    .option('--stills-dir <dir>', 'Write evenly spaced still PNG frames into a directory')
    .option('--max-seconds <sec>', 'Clamp render duration in seconds (useful for quick drafts)')
    .option('--json', 'Output render receipt JSON')
    .action(
      async (
        projectFile: string,
        opts: {
          out: string;
          wav?: string;
          canvas?: string;
          contactSheet?: string;
          stillsDir?: string;
          maxSeconds?: string;
          json?: boolean;
        },
      ) => {
        const { project, absPath } = loadProjectFile(projectFile);
        if (opts.canvas && !(opts.canvas in CANVAS_PRESETS)) {
          throw new VizardError('E_ARGS', `Unknown canvas preset "${opts.canvas}"`);
        }
        const maxSeconds = opts.maxSeconds !== undefined ? Number(opts.maxSeconds) : undefined;
        if (maxSeconds !== undefined && (!Number.isFinite(maxSeconds) || maxSeconds <= 0)) {
          throw new VizardError('E_ARGS', `Invalid --max-seconds ${opts.maxSeconds}`);
        }
        const plan = compileProjectTimeline(project, {
          baseDir: dirname(absPath),
          wavOverride: opts.wav,
          canvasPresetOverride: opts.canvas as CanvasPresetName | undefined,
          maxSeconds,
        });
        const receipt = await renderPlanToVideo(plan, {
          outputPath: opts.out,
          contactSheetPath: opts.contactSheet,
          stillsDir: opts.stillsDir,
        });
        if (opts.json) {
          printJson(receipt);
        } else {
          console.log(`Rendered ${receipt.outputPath} (${Math.round(receipt.bytes / 1024)} KB, ${receipt.frameCount} frames @ ${receipt.fps}fps)`);
          if (receipt.contactSheetPath) console.log(`Contact sheet: ${receipt.contactSheetPath}`);
        }
      },
    );

  program
    .command('sysex <projectFile>')
    .description('Export a vizard/project@1 base patch as a 7-bit MIDI SysEx (.syx) preset for VizardFM hardware')
    .requiredOption('-o, --out <syxPath>', 'Output .syx file path')
    .option('--slot <0..23>', 'Hardware preset slot 0..23', '0')
    .option('--name <label>', 'Hardware preset name (max 23 ASCII chars)')
    .option('--json', 'Output JSON')
    .action((projectFile: string, opts: { out: string; slot: string; name?: string; json?: boolean }) => {
      const { project } = loadProjectFile(projectFile);
      const slotId = Number(opts.slot);
      const res = writePresetSysex(project, resolve(opts.out), { slotId, name: opts.name });
      const warnings = stageWarnings(project, 'Hardware presets carry the base patch only');
      if (opts.json) printJson({ ...res, warnings });
      else warnings.forEach((w) => console.warn(`Warning: ${w}`));
      if (!opts.json) console.log(`Wrote ${res.outputPath} (slot ${res.slotId}, ${res.sceneName} / ${res.paletteName}, CRC16=0x${res.crc16Hex})`);
    });

  program
    .command('preview [projectFile]')
    .description('Start a plain-HTTP LAN preview server with 240x240 FM-1 / HD stage, Mediabunny MP4, & WebMIDI')
    .option('--wav <path>', 'WAV audio file to stream')
    .option('--port <port>', 'Port to listen on (0 = ephemeral)', '0')
    .option('--host <host>', 'Host interface to bind', '0.0.0.0')
    .action(async (projectFile: string | undefined, opts: { wav?: string; port: string; host: string }) => {
      let project: VizardProject | undefined;
      let projectPath: string | undefined;
      if (projectFile) {
        const loaded = loadProjectFile(projectFile);
        project = loaded.project;
        projectPath = loaded.absPath;
      }
      const handle = await startPreviewServer({
        project,
        projectPath,
        wavPath: opts.wav,
        host: opts.host,
        port: Number(opts.port),
      });
      if (project) {
        stageWarnings(project, 'The live preview plays the base patch only; use `vizard render` to see them').forEach((w) =>
          console.warn(`Warning: ${w}`),
        );
      }
      console.log(`agent-vizard preview running:`);
      console.log(`  Local: ${handle.localUrl}`);
      if (handle.lanUrl) console.log(`  LAN:   ${handle.lanUrl}`);
      console.log(`Press Ctrl+C to stop.`);
      await new Promise<void>((resolveStop) => {
        const stop = () => {
          handle.close().finally(resolveStop);
        };
        process.once('SIGINT', stop);
        process.once('SIGTERM', stop);
      });
    });

  return program;
}

function stageWarnings(project: VizardProject, reason: string): string[] {
  const parts: string[] = [];
  if (project.sprites?.length) parts.push(`${project.sprites.length} sprite layer(s)`);
  if (project.stage) parts.push('the stage layout');
  return parts.length ? [`${parts.join(' and ')} ignored. ${reason}.`] : [];
}

export async function runCli(argv: string[] = process.argv): Promise<void> {
  const program = createCli();
  try {
    await program.parseAsync(argv);
  } catch (err) {
    if (err instanceof VizardError) {
      console.error(`[${err.code}] ${err.message}`);
      process.exitCode = 1;
      return;
    }
    throw err;
  }
}
