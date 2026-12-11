// SPDX-License-Identifier: MPL-2.0
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseVizardProject, type VizardSprite } from '../src/schema/project.ts';
import { loadSpriteAsset, type LoadedSpriteAsset } from '../src/sprites/assets.ts';
import { scheduleSprites, tagSequence, type SpriteAudioFrame } from '../src/sprites/schedule.ts';
import { compileProjectTimeline } from '../src/timeline/compile.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE_DIR = join(ROOT, 'templates', 'sprite-stage');
const TEMPLATE = join(TEMPLATE_DIR, 'window-wizard.vizard.json');
const ART = join(TEMPLATE_DIR, 'art', 'build');

const readTemplate = () => JSON.parse(readFileSync(TEMPLATE, 'utf8'));

/** A hand-made asset: tag "a" = frames 0..2 at 100 ms, tag "b" = frame 3 at 50 ms. */
function fakeAsset(): LoadedSpriteAsset {
  const frame = (durationMs: number) => ({ sx: 0, sy: 0, sw: 4, sh: 4, ox: 0, oy: 0, srcW: 4, srcH: 4, durationMs });
  return {
    sheetPath: 'fake.png',
    normalPath: null,
    sheetSize: { width: 16, height: 4 },
    frames: [frame(100), frame(100), frame(100), frame(50)],
    tags: { a: { from: 0, to: 2, direction: 'forward' }, b: { from: 3, to: 3, direction: 'forward' } },
    tagOrder: ['a', 'b'],
    sha256: 'x',
  };
}

function frames(count: number, fps: number, beatAt: number[] = []): SpriteAudioFrame[] {
  return Array.from({ length: count }, (_, i) => ({
    timeSec: i / fps,
    bands: new Array(16).fill(0),
    rms: 0,
    beatPulse: beatAt.includes(i) ? 255 : 0,
  }));
}

describe('sprite layer schema', () => {
  it('accepts the sprite-stage template', () => {
    const p = parseVizardProject(readTemplate());
    expect(p.sprites?.map((s) => s.id)).toEqual(['room', 'wizard']);
  });

  it('rejects a sprite with both a manifest and loose files', () => {
    const raw = readTemplate();
    raw.sprites[0].sheet = 'a.png';
    raw.sprites[0].atlas = 'a.json';
    expect(() => parseVizardProject(raw)).toThrow(/either "manifest" or both "sheet" and "atlas"/);
  });

  it('rejects duplicate sprite ids and cues naming unknown sprites', () => {
    const dup = readTemplate();
    dup.sprites[1].id = 'room';
    expect(() => parseVizardProject(dup)).toThrow(/Duplicate sprite id "room"/);
    const unknown = readTemplate();
    unknown.timeline.push({ bar: 2, sprites: { ghost: { visible: false } } });
    expect(() => parseVizardProject(unknown)).toThrow(/unknown sprite "ghost"/);
  });
});

describe('agent-sprites asset loading', () => {
  it('reads the manifest, atlas tags, and paired normal sheet', () => {
    const sprite = parseVizardProject(readTemplate()).sprites![1];
    const asset = loadSpriteAsset(sprite, TEMPLATE_DIR);
    expect(Object.keys(asset.tags).sort()).toEqual(['cast', 'idle', 'room']);
    expect(asset.normalPath).toMatch(/window-wizard\.normal\.png$/);
    expect(asset.sheetSize.height).toBe(54);
  });

  it('fails hard when a file no longer matches its manifest integrity record', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vizard-sprite-'));
    try {
      for (const f of ['sprite-manifest.json', 'window-wizard.png', 'window-wizard.atlas.json', 'window-wizard.normal.png']) {
        copyFileSync(join(ART, f), join(dir, f));
      }
      const atlas = join(dir, 'window-wizard.atlas.json');
      writeFileSync(atlas, readFileSync(atlas, 'utf8') + ' ');
      const sprite = { id: 'w', manifest: 'sprite-manifest.json' } as VizardSprite;
      expect(() => loadSpriteAsset(sprite, dir)).toThrow(/manifest records/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reports a missing sheet as not found', () => {
    const sprite = { id: 'w', sheet: 'nope.png', atlas: 'nope.json' } as VizardSprite;
    expect(() => loadSpriteAsset(sprite, TEMPLATE_DIR)).toThrow(/sheet not found/);
  });
});

describe('sprite scheduling', () => {
  it('expands Aseprite tag directions', () => {
    expect(tagSequence({ from: 2, to: 5, direction: 'forward' })).toEqual([2, 3, 4, 5]);
    expect(tagSequence({ from: 2, to: 5, direction: 'reverse' })).toEqual([5, 4, 3, 2]);
    expect(tagSequence({ from: 2, to: 5, direction: 'pingpong' })).toEqual([2, 3, 4, 5, 4, 3]);
    expect(tagSequence({ from: 2, to: 5, direction: 'pingpong_reverse' })).toEqual([5, 4, 3, 2, 3, 4]);
  });

  it('loops a tag on atlas durations and steps one frame per beat', () => {
    const asset = fakeAsset();
    const loop = scheduleSprites([{ id: 's', manifest: 'm', tag: 'a' }], [asset], frames(8, 20), [], { bpm: 120, beatsPerBar: 4 });
    // 20 fps = 50 ms per output frame, 100 ms per atlas frame.
    expect(loop.map((r) => r[0][0])).toEqual([0, 0, 1, 1, 2, 2, 0, 0]);
    const beat = scheduleSprites([{ id: 's', manifest: 'm', tag: 'a', playback: 'beat' }], [asset], frames(5, 2), [], {
      bpm: 120,
      beatsPerBar: 4,
    });
    // 120 bpm = 0.5 s per beat = one output frame at 2 fps.
    expect(beat.map((r) => r[0][0])).toEqual([0, 1, 2, 0, 1]);
  });

  it('plays a reaction tag on a rising beat edge, then returns to the base tag', () => {
    const asset = fakeAsset();
    const sprite: VizardSprite = {
      id: 's',
      manifest: 'm',
      tag: 'a',
      playback: 'hold',
      reactions: [{ on: 'beat', tag: 'b', holdSec: 0.1 }],
    };
    const rows = scheduleSprites([sprite], [asset], frames(6, 20, [1, 2, 4]), [], { bpm: 120, beatsPerBar: 4 });
    // Beat frames 1 and 2 are one held pulse (no new rising edge at 2); frame 4 is a new edge.
    expect(rows.map((r) => r[0][0])).toEqual([0, 3, 3, 0, 3, 3]);
  });

  it('bounces on a band and applies cue tags, visibility and tweened moves', () => {
    const asset = fakeAsset();
    const audio = frames(5, 10);
    audio[1] = { ...audio[1], bands: audio[1].bands.map((_, i) => (i === 3 ? 255 : 0)) };
    const sprite: VizardSprite = { id: 's', manifest: 'm', tag: 'a', x: 0, y: 10, scale: 2, bounce: { on: { band: 3 }, pixels: 2 } };
    const rows = scheduleSprites(
      [sprite],
      [asset],
      audio,
      [
        { atSec: 0.2, tweenSec: 0.2, sprites: { s: { x: 20, tag: 'b' } } },
        { atSec: 0.4, tweenSec: 0, sprites: { s: { visible: false } } },
      ],
      { bpm: 120, beatsPerBar: 4 },
    );
    expect(rows[1][0][2]).toBe(10 - 2 * 2); // bounce lifts by pixels x scale
    expect(rows[2][0]).toEqual([3, 0, 10, 1, 255]); // tween starts at x=0 with the new tag
    expect(rows[3][0][1]).toBe(10); // halfway
    expect(rows[4][0]).toEqual([3, 20, 10, 0, 255]); // arrived and hidden
  });

  it('rejects a cue that names a tag the atlas does not have', () => {
    expect(() =>
      scheduleSprites([{ id: 's', manifest: 'm', tag: 'a' }], [fakeAsset()], frames(2, 10), [
        { atSec: 0, tweenSec: 0, sprites: { s: { tag: 'missing' } } },
      ], { bpm: 120, beatsPerBar: 4 }),
    ).toThrow(/no tag "missing"/);
  });
});

describe('sprite stage compilation', () => {
  it('compiles per-frame sprite rows, a stage, and a digest that covers the art', () => {
    const plan = compileProjectTimeline(parseVizardProject(readTemplate()), { baseDir: TEMPLATE_DIR, maxSeconds: 1 });
    expect(plan.stage?.viz).toMatchObject({ x: 90, y: 30, width: 120, height: 165, pixelSize: 2 });
    expect(plan.sprites?.map((l) => [l.id, l.layer, l.light?.mode ?? null])).toEqual([
      ['room', 'above', null],
      ['wizard', 'above', 'audio-lamp'],
    ]);
    expect(plan.frames[0].sprites).toHaveLength(2);
    const moved = readTemplate();
    moved.sprites[1].x = 5;
    const plan2 = compileProjectTimeline(parseVizardProject(moved), { baseDir: TEMPLATE_DIR, maxSeconds: 1 });
    expect(plan2.telemetrySha256).not.toBe(plan.telemetrySha256);
  });

  it('rejects a viz rectangle outside the canvas and light without a normal map', () => {
    const outside = readTemplate();
    outside.stage.viz.width = 1000;
    expect(() => compileProjectTimeline(parseVizardProject(outside), { baseDir: TEMPLATE_DIR, maxSeconds: 0.5 })).toThrow(
      /must lie inside/,
    );
    const unlit = readTemplate();
    unlit.sprites[1] = { ...unlit.sprites[1], manifest: undefined, sheet: 'art/build/window-wizard.png', atlas: 'art/build/window-wizard.atlas.json' };
    expect(() => compileProjectTimeline(parseVizardProject(unlit), { baseDir: TEMPLATE_DIR, maxSeconds: 0.5 })).toThrow(
      /needs a normal map/,
    );
  });
});
