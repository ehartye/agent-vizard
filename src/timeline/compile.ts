// SPDX-License-Identifier: MPL-2.0
// Deterministic compiler turning a vizard/project@1 + WAV/synthetic audio into frame-exact VizEngine states.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  DEFAULT_CUSTOM_GLSL,
  PALETTES,
  SCENES,
  VIZ_FLAG,
  resolvePalette,
  resolvePreset,
  resolveScene,
  resolveSceneParams,
  resolveStingerMask,
} from '../catalog/scenes.ts';
import { analyzeMonoAudio, type AudioAnalysisSummary } from '../audio/analyzer.ts';
import { generateSyntheticStereoAudio } from '../audio/synthetic.ts';
import { readWavFile } from '../audio/wav.ts';
import { VizardError } from '../errors.ts';
import {
  CANVAS_PRESETS,
  type CanvasPresetName,
  type VizardFlags,
  type VizardProject,
  type VizardSpriteCue,
} from '../schema/project.ts';
import { loadSpriteAsset, type LoadedSpriteAsset, type SpriteAtlasFrame } from '../sprites/assets.ts';
import { scheduleSprites, type SpriteFrameState } from '../sprites/schedule.ts';

export interface CompiledVizFrame {
  frameIndex: number;
  timeSec: number;
  bands: number[];
  rms: number;
  rmsDb: number;
  beatPulse: number;
  sceneId: number;
  paletteId: number;
  params: number[];
  flags: number;
  stingers: number;
  masterGain: number;
  bpm: number;
  /** Per sprite layer, in plan.sprites order: [atlasFrame, x, y, visible, opacity 0..255]. */
  sprites?: SpriteFrameState[];
}

export type StageBlend = 'source-over' | 'screen' | 'lighter' | 'multiply' | 'overlay' | 'soft-light';

export interface CompiledStage {
  background: string;
  viz: { x: number; y: number; width: number; height: number; pixelSize: number; opacity: number; blend: StageBlend };
}

export interface CompiledSpriteLayer {
  id: string;
  sheetPath: string;
  normalPath: string | null;
  sheetSize: { width: number; height: number };
  frames: SpriteAtlasFrame[];
  scale: number;
  layer: 'below' | 'above';
  blend: StageBlend;
  flipX: boolean;
  light: { mode: 'audio-lamp' | 'beat-rim' | 'warm-lantern'; glow: number; color: string | null } | null;
  sha256: string;
}

export interface CompiledRenderPlan {
  title: string;
  renderWidth: number;
  renderHeight: number;
  outputWidth: number;
  outputHeight: number;
  upscaleFilter: 'neighbor' | 'lanczos';
  fps: number;
  seed: number;
  bpm: number;
  beatsPerBar: number;
  customGlsl: string;
  wavPath: string | null;
  syntheticAudio?: { left: Float32Array; right: Float32Array; sampleRate: number };
  frames: CompiledVizFrame[];
  telemetrySha256: string;
  summary: AudioAnalysisSummary;
  scenesUsed: string[];
  palettesUsed: string[];
  /** Present when the project declares a stage or sprite layers. */
  stage?: CompiledStage;
  sprites?: CompiledSpriteLayer[];
}

export interface CompileOptions {
  baseDir?: string;
  wavOverride?: string;
  canvasPresetOverride?: CanvasPresetName;
  maxSeconds?: number;
}

function encodeFlags(flags: VizardFlags | undefined, baseFlags: number): number {
  let out = baseFlags;
  if (!flags) return out;
  if (flags.trails !== undefined) {
    out = flags.trails ? out | VIZ_FLAG.FX_TRAILS : out & ~VIZ_FLAG.FX_TRAILS;
  }
  if (flags.beatPunch !== undefined) {
    out = flags.beatPunch ? out | VIZ_FLAG.BEAT_PUNCH : out & ~VIZ_FLAG.BEAT_PUNCH;
  }
  if (flags.lfoDrift !== undefined) {
    out = flags.lfoDrift ? out | VIZ_FLAG.LFO_DRIFT : out & ~VIZ_FLAG.LFO_DRIFT;
  }
  if (flags.symmetry !== undefined) {
    const sym = flags.symmetry === '4-way' ? 2 : flags.symmetry === '2-way' ? 1 : 0;
    out = (out & ~VIZ_FLAG.SYM_MASK) | (sym << VIZ_FLAG.SYM_SHIFT);
  }
  return out;
}

function readFeluccaMetaBpm(metaPath: string): number | undefined {
  if (!existsSync(metaPath)) {
    throw new VizardError('E_NOT_FOUND', `feluccaMeta file not found: ${metaPath}`);
  }
  const raw = JSON.parse(readFileSync(metaPath, 'utf8')) as Record<string, unknown>;
  if (typeof raw.bpm === 'number' && raw.bpm >= 40 && raw.bpm <= 240) {
    return raw.bpm;
  }
  if (raw.pattern && typeof (raw.pattern as Record<string, unknown>).bpm === 'number') {
    const b = (raw.pattern as Record<string, unknown>).bpm as number;
    if (b >= 40 && b <= 240) return b;
  }
  return undefined;
}

export function compileProjectTimeline(
  project: VizardProject,
  opts: CompileOptions = {},
): CompiledRenderPlan {
  const baseDir = opts.baseDir ?? process.cwd();

  // 1. Resolve canvas geometry
  const presetName = opts.canvasPresetOverride ?? project.canvas?.preset ?? '720p';
  const presetGeo = CANVAS_PRESETS[presetName];
  const renderWidth = project.canvas?.width ?? presetGeo.renderWidth;
  const renderHeight = project.canvas?.height ?? presetGeo.renderHeight;
  const outputWidth = project.canvas?.outputWidth ?? (project.canvas?.width ? renderWidth : presetGeo.outputWidth);
  const outputHeight = project.canvas?.outputHeight ?? (project.canvas?.height ? renderHeight : presetGeo.outputHeight);
  const upscaleFilter = project.canvas?.upscaleFilter ?? presetGeo.upscaleFilter;
  const fps = project.canvas?.fps ?? 60;
  const seed = project.canvas?.seed ?? 0x56495a41;

  // 2. Resolve audio & run deterministic FFT/onset analysis
  let mono: Float32Array;
  let sampleRate: number;
  let wavPath: string | null = null;
  let syntheticAudio: { left: Float32Array; right: Float32Array; sampleRate: number } | undefined;
  let declaredBpm: number | undefined;
  let beatsPerBar = 4;
  let offsetSec = 0;
  let durationSec: number | undefined;
  const masterGainFloat = project.audio.masterGain ?? 1.0;
  const masterGainByte = Math.max(0, Math.min(255, Math.round(masterGainFloat * 128)));
  const fftSmoothing = project.audio.fftSmoothing ?? 0.55;
  const syncDelayMs = project.audio.syncDelayMs ?? 0;

  if (opts.wavOverride || 'wav' in project.audio) {
    const rawWavPath = opts.wavOverride ?? ('wav' in project.audio ? project.audio.wav : '');
    wavPath = resolve(baseDir, rawWavPath);
    if (!existsSync(wavPath)) {
      throw new VizardError('E_NOT_FOUND', `Audio WAV file not found: ${wavPath}`);
    }
    const decoded = readWavFile(wavPath);
    mono = decoded.mono;
    sampleRate = decoded.sampleRate;
    if ('wav' in project.audio) {
      beatsPerBar = project.audio.beatsPerBar ?? 4;
      offsetSec = project.audio.offsetSec ?? 0;
      durationSec = project.audio.durationSec;
      declaredBpm = project.audio.bpm;
      if (declaredBpm === undefined && project.audio.feluccaMeta) {
        declaredBpm = readFeluccaMetaBpm(resolve(baseDir, project.audio.feluccaMeta));
      } else if (declaredBpm === undefined && existsSync(`${wavPath}.meta.json`)) {
        try {
          declaredBpm = readFeluccaMetaBpm(`${wavPath}.meta.json`);
        } catch {
          // Ignore malformed optional sidecar
        }
      }
    }
  } else {
    const syn = project.audio.synthetic;
    declaredBpm = syn.bpm ?? 120;
    beatsPerBar = syn.beatsPerBar ?? 4;
    durationSec = syn.durationSec;
    syntheticAudio = generateSyntheticStereoAudio({
      pattern: syn.pattern,
      bpm: declaredBpm,
      durationSec: opts.maxSeconds ? Math.min(syn.durationSec, opts.maxSeconds) : syn.durationSec,
      sampleRate: 48000,
    });
    sampleRate = syntheticAudio.sampleRate;
    mono = new Float32Array(syntheticAudio.left.length);
    for (let i = 0; i < mono.length; i++) {
      mono[i] = 0.5 * (syntheticAudio.left[i] + syntheticAudio.right[i]);
    }
  }

  if (opts.maxSeconds !== undefined) {
    durationSec = durationSec !== undefined ? Math.min(durationSec, opts.maxSeconds) : opts.maxSeconds;
  }

  const { frames: audioFrames, summary } = analyzeMonoAudio(mono, sampleRate, {
    fps,
    fftSmoothing,
    syncDelayMs,
    offsetSec,
    durationSec,
  });

  const bpm = declaredBpm ?? (summary.bpmLocked ? summary.detectedBpm : 120);
  const secPerBeat = 60 / bpm;

  // 3. Resolve base patch
  let baseSceneId = 0;
  let basePaletteId = 0;
  let baseParams = [128, 128, 96, 160, 128, 128, 64, 128];
  let baseFlags = VIZ_FLAG.FX_TRAILS | VIZ_FLAG.BEAT_PUNCH;

  if (project.patch.preset) {
    const p = resolvePreset(project.patch.preset);
    baseSceneId = p.sceneId;
    basePaletteId = p.paletteId;
    baseParams = [...p.params];
    baseFlags = p.flags;
  }
  if (project.patch.scene !== undefined) {
    baseSceneId = resolveScene(project.patch.scene).id;
  }
  if (project.patch.palette !== undefined) {
    basePaletteId = resolvePalette(project.patch.palette).id;
  }
  baseParams = resolveSceneParams(baseSceneId, project.patch.params, baseParams, project.patch.rawParams);
  baseFlags = encodeFlags(project.patch.flags, baseFlags);

  let customGlsl = DEFAULT_CUSTOM_GLSL;
  if (project.patch.glslFile) {
    const glslPath = resolve(baseDir, project.patch.glslFile);
    if (!existsSync(glslPath)) {
      throw new VizardError('E_NOT_FOUND', `Custom GLSL file not found: ${glslPath}`);
    }
    customGlsl = readFileSync(glslPath, 'utf8');
  } else if (project.patch.glsl) {
    customGlsl = project.patch.glsl;
  }

  const autoBeatMask = project.patch.autoBeatStingers
    ? resolveStingerMask(project.patch.autoBeatStingers.stingers)
    : 0;
  const autoBeatThreshold = project.patch.autoBeatStingers?.threshold ?? 160;
  const autoBeatHold = project.patch.autoBeatStingers?.holdFrames ?? 4;

  // 4. Resolve and sort timeline cues
  interface ResolvedCue {
    atSec: number;
    tweenSec: number;
    preset?: ReturnType<typeof resolvePreset>;
    sceneId?: number;
    paletteId?: number;
    params?: Record<string, string | number> | readonly number[];
    rawParams?: readonly number[];
    flags?: VizardFlags;
    stingerMask: number;
    stingerEndSec: number;
    sprites?: Record<string, VizardSpriteCue>;
  }

  const cues: ResolvedCue[] = (project.timeline ?? [])
    .map((cue) => {
      const atSec =
        cue.atSec !== undefined
          ? cue.atSec
          : (((cue.bar ?? 1) - 1) * beatsPerBar + ((cue.beat ?? 1) - 1)) * secPerBeat;
      const tweenSec =
        cue.tweenSec !== undefined
          ? cue.tweenSec
          : cue.tweenBeats !== undefined
            ? cue.tweenBeats * secPerBeat
            : 0;
      const stingerMask = resolveStingerMask(cue.stingers);
      const stingerDur =
        cue.stingerDurationSec !== undefined
          ? cue.stingerDurationSec
          : cue.stingerDurationBeats !== undefined
            ? cue.stingerDurationBeats * secPerBeat
            : 0.25;
      return {
        atSec,
        tweenSec,
        preset: cue.preset ? resolvePreset(cue.preset) : undefined,
        sceneId: cue.scene !== undefined ? resolveScene(cue.scene).id : undefined,
        paletteId: cue.palette !== undefined ? resolvePalette(cue.palette).id : undefined,
        params: cue.params,
        rawParams: cue.rawParams,
        flags: cue.flags,
        stingerMask,
        stingerEndSec: atSec + stingerDur,
        sprites: cue.sprites,
      };
    })
    .sort((a, b) => a.atSec - b.atSec);

  // 4b. Resolve the stage and sprite layers (agent-sprites build outputs)
  const spriteDefs = project.sprites ?? [];
  const hasStage = project.stage !== undefined || spriteDefs.length > 0;
  let stage: CompiledStage | undefined;
  let spriteLayers: CompiledSpriteLayer[] | undefined;
  let spriteRows: SpriteFrameState[][] | undefined;
  if (hasStage) {
    const v = project.stage?.viz ?? {};
    const vx = v.x ?? 0;
    const vy = v.y ?? 0;
    const vw = v.width ?? renderWidth - vx;
    const vh = v.height ?? renderHeight - vy;
    if (vx + vw > renderWidth || vy + vh > renderHeight || vw < 2 || vh < 2) {
      throw new VizardError(
        'E_SCHEMA',
        `stage.viz rectangle (${vx},${vy} ${vw}x${vh}) must lie inside the ${renderWidth}x${renderHeight} render canvas`,
      );
    }
    stage = {
      background: project.stage?.background ?? '#000000',
      viz: { x: vx, y: vy, width: vw, height: vh, pixelSize: v.pixelSize ?? 1, opacity: v.opacity ?? 1, blend: v.blend ?? 'source-over' },
    };
    const assets: LoadedSpriteAsset[] = spriteDefs.map((sp) => loadSpriteAsset(sp, baseDir));
    spriteLayers = spriteDefs.map((sp, i) => ({
      id: sp.id,
      sheetPath: assets[i].sheetPath,
      normalPath: assets[i].normalPath,
      sheetSize: assets[i].sheetSize,
      frames: assets[i].frames,
      scale: sp.scale ?? 1,
      layer: sp.layer ?? 'above',
      blend: sp.blend ?? 'source-over',
      flipX: sp.flipX ?? false,
      light: sp.light
        ? { mode: sp.light.mode ?? 'audio-lamp', glow: sp.light.glow ?? 0.5, color: sp.light.color ?? null }
        : null,
      sha256: assets[i].sha256,
    }));
    for (const layer of spriteLayers) {
      if (layer.light && !layer.normalPath) {
        throw new VizardError(
          'E_SPRITE',
          `Sprite "${layer.id}": "light" needs a normal map; build the sprite with "normal": true or remove "light"`,
        );
      }
    }
    spriteRows = scheduleSprites(
      spriteDefs,
      assets,
      audioFrames,
      cues.filter((c) => c.sprites).map((c) => ({ atSec: c.atSec, tweenSec: c.tweenSec, sprites: c.sprites! })),
      { bpm, beatsPerBar },
    );
  }

  // 5. Step frames deterministically
  let curSceneId = baseSceneId;
  let curPaletteId = basePaletteId;
  let curParams = [...baseParams];
  let curFlags = baseFlags;
  let cueIdx = 0;

  interface ParamTween {
    startSec: number;
    endSec: number;
    from: number[];
    to: number[];
    sceneId: number;
  }
  let activeTween: ParamTween | null = null;
  let autoBeatRemaining = 0;

  const scenesUsedSet = new Set<string>();
  const palettesUsedSet = new Set<string>();
  const compiledFrames: CompiledVizFrame[] = new Array(audioFrames.length);
  const hash = createHash('sha256');
  if (stage && spriteLayers) {
    // Sprite projects fold their stage layout and asset bytes into the digest; plain projects keep their old digest.
    hash.update(
      JSON.stringify({
        stage,
        sprites: spriteLayers.map((l) => [l.id, l.sha256, l.scale, l.layer, l.blend, l.flipX, l.light]),
      }),
    );
  }

  for (let i = 0; i < audioFrames.length; i++) {
    const af = audioFrames[i];
    const t = af.timeSec;

    while (cueIdx < cues.length && cues[cueIdx].atSec <= t + 1e-6) {
      const c = cues[cueIdx++];
      const prevParams = [...curParams];
      if (c.preset) {
        curSceneId = c.preset.sceneId;
        curPaletteId = c.preset.paletteId;
        curParams = [...c.preset.params];
        curFlags = c.preset.flags;
      }
      if (c.sceneId !== undefined) curSceneId = c.sceneId;
      if (c.paletteId !== undefined) curPaletteId = c.paletteId;
      if (c.flags) curFlags = encodeFlags(c.flags, curFlags);
      if (c.params !== undefined || c.rawParams !== undefined) {
        const nextParams = resolveSceneParams(curSceneId, c.params, curParams, c.rawParams);
        if (c.tweenSec > 0) {
          activeTween = {
            startSec: c.atSec,
            endSec: c.atSec + c.tweenSec,
            from: prevParams,
            to: nextParams,
            sceneId: curSceneId,
          };
        } else {
          activeTween = null;
        }
        curParams = nextParams;
      }
    }

    let frameParams = curParams;
    if (activeTween && activeTween.sceneId === curSceneId) {
      if (t >= activeTween.endSec) {
        frameParams = activeTween.to;
        activeTween = null;
      } else {
        const frac = Math.max(0, Math.min(1, (t - activeTween.startSec) / (activeTween.endSec - activeTween.startSec)));
        const discrete = SCENES[curSceneId].discreteOptions;
        frameParams = activeTween.to.map((target, idx) =>
          idx in discrete
            ? target
            : Math.round(activeTween!.from[idx] + (target - activeTween!.from[idx]) * frac),
        );
      }
    }

    let stingers = 0;
    for (const c of cues) {
      if (c.stingerMask && t >= c.atSec - 1e-6 && t < c.stingerEndSec) {
        stingers |= c.stingerMask;
      }
    }
    if (autoBeatMask) {
      if (af.beatPulse >= autoBeatThreshold) {
        autoBeatRemaining = autoBeatHold;
      }
      if (autoBeatRemaining > 0) {
        stingers |= autoBeatMask;
        autoBeatRemaining--;
      }
    }

    scenesUsedSet.add(SCENES[curSceneId].name);
    palettesUsedSet.add(PALETTES[curPaletteId].name);

    const frame: CompiledVizFrame = {
      frameIndex: i,
      timeSec: t,
      bands: af.bands,
      rms: af.rms,
      rmsDb: af.rmsDb,
      beatPulse: af.beatPulse,
      sceneId: curSceneId,
      paletteId: curPaletteId,
      params: [...frameParams],
      flags: curFlags,
      stingers,
      masterGain: masterGainByte,
      bpm: Math.round(bpm),
      ...(spriteRows ? { sprites: spriteRows[i] } : {}),
    };
    compiledFrames[i] = frame;

    // Deterministic telemetry digest (exact 29-byte viz_frame_t + stingers)
    const digestRow = new Uint8Array(31);
    for (let b = 0; b < 16; b++) digestRow[b] = af.bands[b];
    digestRow[16] = af.rms;
    digestRow[17] = af.beatPulse;
    digestRow[18] = curSceneId;
    digestRow[19] = curPaletteId;
    for (let k = 0; k < 8; k++) digestRow[20 + k] = frameParams[k];
    digestRow[28] = curFlags;
    digestRow[29] = stingers & 0xff;
    digestRow[30] = (stingers >> 8) & 0xff;
    hash.update(digestRow);
    if (spriteRows) {
      const row = spriteRows[i];
      const spriteDigest = new Int32Array(row.length * 5);
      row.forEach((st, k) => spriteDigest.set(st, k * 5));
      hash.update(new Uint8Array(spriteDigest.buffer));
    }
  }

  return {
    title: project.title ?? (wavPath ? dirname(wavPath).split(/[\\/]/).pop() ?? 'Vizard Project' : 'Vizard Project'),
    renderWidth,
    renderHeight,
    outputWidth,
    outputHeight,
    upscaleFilter,
    fps,
    seed,
    bpm,
    beatsPerBar,
    customGlsl,
    wavPath,
    syntheticAudio,
    frames: compiledFrames,
    telemetrySha256: hash.digest('hex'),
    summary,
    scenesUsed: [...scenesUsedSet],
    palettesUsed: [...palettesUsedSet],
    ...(stage ? { stage } : {}),
    ...(spriteLayers ? { sprites: spriteLayers } : {}),
  };
}
