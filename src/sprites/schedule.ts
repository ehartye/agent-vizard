// SPDX-License-Identifier: MPL-2.0
// Deterministic per-frame sprite layer scheduling: atlas tag playback, musical clocks, audio reactions, bounce and cues.

import { VizardError } from '../errors.ts';
import type { VizardAudioSource, VizardSprite, VizardSpriteCue } from '../schema/project.ts';
import type { LoadedSpriteAsset, SpriteAtlasTag } from './assets.ts';

export type SpritePlayback = 'loop' | 'beat' | 'step' | 'bar' | 'hold';

/** One sprite's state on one output frame: [atlasFrame, x, y, visible (0|1), opacity (0..255)]. */
export type SpriteFrameState = [number, number, number, number, number];

export interface SpriteAudioFrame {
  timeSec: number;
  bands: readonly number[];
  rms: number;
  beatPulse: number;
}

export interface SpriteTimelineCue {
  atSec: number;
  tweenSec: number;
  sprites: Record<string, VizardSpriteCue>;
}

export interface SpriteClock {
  bpm: number;
  beatsPerBar: number;
  stepsPerBeat?: number;
}

const DEFAULT_THRESHOLD: Record<'beat' | 'rms' | 'band', number> = { beat: 160, rms: 128, band: 160 };

function sourceKind(src: VizardAudioSource): 'beat' | 'rms' | 'band' {
  return typeof src === 'string' ? src : 'band';
}

function sourceValue(src: VizardAudioSource, af: SpriteAudioFrame): number {
  if (src === 'beat') return af.beatPulse;
  if (src === 'rms') return af.rms;
  return af.bands[src.band] ?? 0;
}

/** Expand a tag into the frame indices it plays, honouring the Aseprite direction. */
export function tagSequence(tag: SpriteAtlasTag): number[] {
  const fwd: number[] = [];
  for (let i = tag.from; i <= tag.to; i++) fwd.push(i);
  if (tag.direction === 'reverse') return fwd.reverse();
  if (tag.direction === 'pingpong' && fwd.length > 2) {
    return [...fwd, ...fwd.slice(1, -1).reverse()];
  }
  if (tag.direction === 'pingpong_reverse') {
    const back = [...fwd].reverse();
    return back.length > 2 ? [...back, ...back.slice(1, -1).reverse()] : back;
  }
  return fwd;
}

interface ResolvedTag {
  name: string;
  seq: number[];
  /** Cumulative end time (ms) of each sequence entry. */
  ends: number[];
  totalMs: number;
}

function resolveTag(asset: LoadedSpriteAsset, spriteId: string, name: string | undefined): ResolvedTag {
  if (name === undefined) {
    const first = asset.tagOrder[0];
    if (first !== undefined) return resolveTag(asset, spriteId, first);
    const seq = asset.frames.map((_, i) => i);
    return buildResolved('(all frames)', seq, asset);
  }
  const tag = asset.tags[name];
  if (!tag) {
    const known = asset.tagOrder.length > 0 ? asset.tagOrder.join(', ') : 'none';
    throw new VizardError('E_SPRITE', `Sprite "${spriteId}": atlas has no tag "${name}" (tags: ${known})`);
  }
  return buildResolved(name, tagSequence(tag), asset);
}

function buildResolved(name: string, seq: number[], asset: LoadedSpriteAsset): ResolvedTag {
  const ends: number[] = [];
  let acc = 0;
  for (const fi of seq) {
    acc += asset.frames[fi].durationMs;
    ends.push(acc);
  }
  return { name, seq, ends, totalMs: acc };
}

function frameByDuration(tag: ResolvedTag, elapsedSec: number, speed: number, loop: boolean): number {
  let ms = elapsedSec * 1000 * speed;
  if (loop) ms = ((ms % tag.totalMs) + tag.totalMs) % tag.totalMs;
  else ms = Math.min(ms, tag.totalMs - 1e-6);
  for (let i = 0; i < tag.ends.length; i++) {
    if (ms < tag.ends[i]) return tag.seq[i];
  }
  return tag.seq[tag.seq.length - 1];
}

function frameByClock(tag: ResolvedTag, elapsedSec: number, unitSec: number, speed: number): number {
  const n = Math.floor((elapsedSec / unitSec) * speed + 1e-6);
  return tag.seq[((n % tag.seq.length) + tag.seq.length) % tag.seq.length];
}

interface LayerState {
  sprite: VizardSprite;
  asset: LoadedSpriteAsset;
  baseTag: ResolvedTag;
  baseStartSec: number;
  reaction: { tag: ResolvedTag; startSec: number; untilSec: number } | null;
  prevValues: number[];
  x: number;
  y: number;
  move: { fromX: number; fromY: number; toX: number; toY: number; startSec: number; endSec: number } | null;
  visible: boolean;
  opacity: number;
  reactionTags: ResolvedTag[];
}

/**
 * Compute every sprite layer's state for every output frame.
 * Pure and deterministic: the same inputs always yield the same rows.
 */
export function scheduleSprites(
  sprites: readonly VizardSprite[],
  assets: readonly LoadedSpriteAsset[],
  audioFrames: readonly SpriteAudioFrame[],
  cues: readonly SpriteTimelineCue[],
  clock: SpriteClock,
): SpriteFrameState[][] {
  const secPerBeat = 60 / clock.bpm;
  const stepSec = secPerBeat / (clock.stepsPerBeat ?? 4);
  const barSec = secPerBeat * clock.beatsPerBar;

  const layers: LayerState[] = sprites.map((sp, i) => {
    const asset = assets[i];
    const reactionTags = (sp.reactions ?? []).map((r) => resolveTag(asset, sp.id, r.tag));
    return {
      sprite: sp,
      asset,
      baseTag: resolveTag(asset, sp.id, sp.tag),
      baseStartSec: 0,
      reaction: null,
      prevValues: (sp.reactions ?? []).map(() => 0),
      x: sp.x ?? 0,
      y: sp.y ?? 0,
      move: null,
      visible: sp.visible ?? true,
      opacity: sp.opacity ?? 1,
      reactionTags,
    };
  });

  // Validate cue tags up front so a typo fails before rendering starts.
  for (const cue of cues) {
    for (const [id, c] of Object.entries(cue.sprites)) {
      const layer = layers.find((l) => l.sprite.id === id);
      if (layer && c.tag !== undefined) resolveTag(layer.asset, id, c.tag);
    }
  }
  const sortedCues = [...cues].sort((a, b) => a.atSec - b.atSec);
  let cueIdx = 0;

  const out: SpriteFrameState[][] = new Array(audioFrames.length);
  for (let fi = 0; fi < audioFrames.length; fi++) {
    const af = audioFrames[fi];
    const t = af.timeSec;

    while (cueIdx < sortedCues.length && sortedCues[cueIdx].atSec <= t + 1e-6) {
      const cue = sortedCues[cueIdx++];
      for (const [id, c] of Object.entries(cue.sprites)) {
        const layer = layers.find((l) => l.sprite.id === id);
        if (!layer) continue;
        if (c.tag !== undefined) {
          layer.baseTag = resolveTag(layer.asset, id, c.tag);
          layer.baseStartSec = cue.atSec;
          layer.reaction = null;
        }
        if (c.visible !== undefined) layer.visible = c.visible;
        if (c.opacity !== undefined) layer.opacity = c.opacity;
        if (c.x !== undefined || c.y !== undefined) {
          const toX = c.x ?? layer.x;
          const toY = c.y ?? layer.y;
          if (cue.tweenSec > 0) {
            layer.move = { fromX: layer.x, fromY: layer.y, toX, toY, startSec: cue.atSec, endSec: cue.atSec + cue.tweenSec };
          } else {
            layer.move = null;
          }
          layer.x = toX;
          layer.y = toY;
        }
      }
    }

    const row: SpriteFrameState[] = new Array(layers.length);
    for (let li = 0; li < layers.length; li++) {
      const layer = layers[li];
      const sp = layer.sprite;
      const speed = sp.speed ?? 1;

      if (layer.reaction && t >= layer.reaction.untilSec - 1e-9) layer.reaction = null;
      (sp.reactions ?? []).forEach((r, ri) => {
        const v = sourceValue(r.on, af);
        const th = r.threshold ?? DEFAULT_THRESHOLD[sourceKind(r.on)];
        const rising = v >= th && layer.prevValues[ri] < th;
        layer.prevValues[ri] = v;
        if (rising && !layer.reaction) {
          const tag = layer.reactionTags[ri];
          const holdSec =
            r.holdSec !== undefined
              ? r.holdSec
              : r.holdBeats !== undefined
                ? r.holdBeats * secPerBeat
                : tag.totalMs / 1000 / speed;
          layer.reaction = { tag, startSec: t, untilSec: t + holdSec };
        }
      });

      let frame: number;
      if (layer.reaction) {
        const r = layer.reaction;
        const holdLonger = r.untilSec - r.startSec > r.tag.totalMs / 1000 / speed + 1e-6;
        frame = frameByDuration(r.tag, t - r.startSec, speed, holdLonger);
      } else {
        const elapsed = t - layer.baseStartSec;
        const mode: SpritePlayback = sp.playback ?? 'loop';
        if (mode === 'hold') frame = layer.baseTag.seq[0];
        else if (mode === 'beat') frame = frameByClock(layer.baseTag, elapsed, secPerBeat, speed);
        else if (mode === 'step') frame = frameByClock(layer.baseTag, elapsed, stepSec, speed);
        else if (mode === 'bar') frame = frameByClock(layer.baseTag, elapsed, barSec, speed);
        else frame = frameByDuration(layer.baseTag, elapsed, speed, true);
      }

      let x = layer.x;
      let y = layer.y;
      if (layer.move) {
        const m = layer.move;
        if (t >= m.endSec) {
          layer.move = null;
        } else {
          const k = Math.max(0, Math.min(1, (t - m.startSec) / (m.endSec - m.startSec)));
          x = Math.round(m.fromX + (m.toX - m.fromX) * k);
          y = Math.round(m.fromY + (m.toY - m.fromY) * k);
        }
      }
      if (sp.bounce) {
        const v = sourceValue(sp.bounce.on, af);
        y -= Math.round((v / 255) * sp.bounce.pixels) * (sp.scale ?? 1);
      }

      row[li] = [frame, x, y, layer.visible ? 1 : 0, Math.round(layer.opacity * 255)];
    }
    out[fi] = row;
  }
  return out;
}
