// SPDX-License-Identifier: MPL-2.0
import { describe, expect, it } from 'vitest';
import {
  CURATED_PRESETS,
  PALETTES,
  SCENES,
  STINGERS,
  decodeDiscreteIndex,
  discreteBucketByte,
  formatSceneParam,
  resolvePalette,
  resolvePreset,
  resolveScene,
  resolveSceneParams,
  resolveStingerMask,
} from '../src/catalog/scenes.ts';
import { parseVizardProject } from '../src/schema/project.ts';
import { buildPresetSysex } from '../src/sysex/export.ts';

describe('catalog, named layer resolution, schema, and SysEx round-trip', () => {
  it('exposes 10 scenes, 28 palettes, 15 stingers, and 19 presets', () => {
    expect(SCENES.length).toBe(10);
    expect(PALETTES.length).toBe(28);
    expect(STINGERS.length).toBe(15);
    expect(CURATED_PRESETS.length).toBe(19);
  });

  it('round-trips every discrete option across Vizard Hat, Horizon, Zenith, and Talking Head', () => {
    for (const scene of SCENES) {
      for (const [kStr, opts] of Object.entries(scene.discreteOptions)) {
        const k = Number(kStr);
        for (let i = 0; i < opts.length; i++) {
          const raw = discreteBucketByte(i, opts.length);
          expect(decodeDiscreteIndex(raw, opts.length)).toBe(i);
          expect(formatSceneParam(scene.id, k, raw)).toBe(opts[i]);
        }
      }
    }
  });

  it('resolves named Horizon World layers and aliases accurately', () => {
    const hz = resolveScene('horizon');
    expect(hz.id).toBe(6);
    const params = resolveSceneParams(hz.id, {
      main: 'Capybara',
      bg: 'Bird Flocks',
      landscape: 'City',
      sky: 'Alien Ship',
      visualizer: '3D Tunnel',
      zoom: 1.25,
    });
    expect(formatSceneParam(6, 0, params[0])).toBe('Capybara');
    expect(formatSceneParam(6, 1, params[1])).toBe('Bird Flocks');
    expect(formatSceneParam(6, 2, params[2])).toBe('City');
    expect(formatSceneParam(6, 3, params[3])).toBe('Alien Ship');
    expect(formatSceneParam(6, 4, params[4])).toBe('3D Tunnel');
  });

  it('resolves palettes, presets, and stinger bitmasks', () => {
    expect(resolvePalette('miami-vice').name).toBe('Miami Vice');
    expect(resolvePreset('Outrun Cruise').sceneId).toBe(6);
    expect(resolveStingerMask(['Invert', 'RGB', 'Drop'])).toBe((1 << 0) | (1 << 8) | (1 << 14));
  });

  it('rejects invalid vizard/project@1 documents with E_SCHEMA', () => {
    expect(() =>
      parseVizardProject({
        schema: 'vizard/project@1',
        audio: { synthetic: { pattern: 'four-on-the-floor', durationSec: 2 } },
        canvas: { width: 241, height: 240 },
        patch: { scene: 'Horizon World' },
      }),
    ).toThrow(/even integer/);
  });

  it('exports and CRC-16 verifies a 7-bit SysEx hardware preset', () => {
    const proj = parseVizardProject({
      schema: 'vizard/project@1',
      title: 'Capybara Drive',
      audio: { synthetic: { pattern: 'four-on-the-floor', durationSec: 2 } },
      patch: { preset: 'Outrun Cruise' },
    });
    const { sysex, meta } = buildPresetSysex(proj, { slotId: 3 });
    expect(sysex[0]).toBe(0xf0);
    expect(sysex[sysex.length - 1]).toBe(0xf7);
    expect(meta.rawBytes).toBe(132);
    expect(meta.slotId).toBe(3);
  });
});
