// SPDX-License-Identifier: MPL-2.0
// Single-source scene, palette, stinger, layer, and preset catalog backed by vendor/vizardfm.

import {
  BUILTIN_PALETTES,
  DEFAULT_CUSTOM_GLSL,
  SCENE_NAMES,
  SCENE_PARAM_LABELS,
  STINGER_DEFS,
} from '../../vendor/vizardfm/bbs/src/renderer.js';
import { VIZ_FLAG } from '../../vendor/vizardfm/bbs/src/protocol.js';
import {
  LOGO_BG_NAMES,
  LOGO_COLOR_NAMES,
  LOGO_MOTION_NAMES,
  LOGO_STYLE_NAMES,
  formatLogoParam,
} from '../../vendor/vizardfm/bbs/src/scenes/logo.js';
import {
  HORIZON_BG_NAMES,
  HORIZON_FACTORY_PRESETS,
  HORIZON_LAND_NAMES,
  HORIZON_MAIN_NAMES,
  HORIZON_SKY_NAMES,
  HORIZON_VIZ_NAMES,
  formatHorizonParam,
  worldZoomPct,
} from '../../vendor/vizardfm/bbs/src/scenes/horizon.js';
import {
  ZENITH_BG_NAMES,
  ZENITH_FACTORY_PRESETS,
  ZENITH_GROUND_NAMES,
  ZENITH_MAIN_NAMES,
  ZENITH_TROPO_NAMES,
  ZENITH_VIZ_NAMES,
  formatZenithParam,
} from '../../vendor/vizardfm/bbs/src/scenes/zenith.js';
import {
  TALKING_HEAD_AD_NAMES,
  TALKING_HEAD_ATMO_NAMES,
  TALKING_HEAD_BACKDROP_NAMES,
  TALKING_HEAD_DESK_NAMES,
  TALKING_HEAD_FACTORY_PRESETS,
  TALKING_HEAD_HOST_NAMES,
  formatTalkingHeadParam,
} from '../../vendor/vizardfm/bbs/src/scenes/talking_head.js';
import { VizardError } from '../errors.ts';

export { DEFAULT_CUSTOM_GLSL, VIZ_FLAG, worldZoomPct };

export interface SceneDescriptor {
  id: number;
  name: string;
  slug: string;
  paramLabels: string[];
  discreteOptions: Record<number, readonly string[]>;
  defaultParams: number[];
}

export interface PaletteDescriptor {
  id: number;
  name: string;
  slug: string;
  stops: number[][];
  hasWorld: boolean;
}

export interface StingerDescriptor {
  bit: number;
  mask: number;
  name: string;
  slug: string;
  note: string;
  key: string;
}

export interface CuratedPreset {
  name: string;
  slug: string;
  source: 'vizardfm-factory' | 'agent-vizard';
  slot?: number;
  sceneId: number;
  sceneName: string;
  paletteId: number;
  paletteName: string;
  params: number[];
  flags: number;
  description: string;
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const DEFAULT_PARAMS = [128, 128, 96, 160, 128, 128, 64, 128];

const DISCRETE_OPTIONS_BY_SCENE: Record<number, Record<number, readonly string[]>> = {
  0: {
    0: LOGO_MOTION_NAMES,
    1: LOGO_COLOR_NAMES,
    2: LOGO_BG_NAMES,
    3: LOGO_STYLE_NAMES,
  },
  6: {
    0: HORIZON_MAIN_NAMES,
    1: HORIZON_BG_NAMES,
    2: HORIZON_LAND_NAMES,
    3: HORIZON_SKY_NAMES,
    4: HORIZON_VIZ_NAMES,
  },
  7: {
    0: ZENITH_MAIN_NAMES,
    1: ZENITH_BG_NAMES,
    2: ZENITH_TROPO_NAMES,
    3: ZENITH_GROUND_NAMES,
    4: ZENITH_VIZ_NAMES,
  },
  8: {
    0: TALKING_HEAD_HOST_NAMES,
    1: TALKING_HEAD_DESK_NAMES,
    2: TALKING_HEAD_AD_NAMES,
    3: TALKING_HEAD_BACKDROP_NAMES,
    4: TALKING_HEAD_ATMO_NAMES,
  },
};

export const SCENES: readonly SceneDescriptor[] = SCENE_NAMES.map((name: string, id: number) => ({
  id,
  name,
  slug: slugify(name),
  paramLabels: [...SCENE_PARAM_LABELS[id]],
  discreteOptions: DISCRETE_OPTIONS_BY_SCENE[id] ?? {},
  defaultParams: [...DEFAULT_PARAMS],
}));

const SCENE_ALIASES: Record<string, number> = {
  hat: 0,
  logo: 0,
  'vizard-hat': 0,
  eyesy: 1,
  orbit: 1,
  scope: 2,
  tek: 2,
  lissajous: 2,
  oscilloscope: 2,
  atari: 3,
  c240: 3,
  lzx: 4,
  rasterizer: 4,
  dx7: 5,
  wireframe: 5,
  horizon: 6,
  zenith: 7,
  talking: 8,
  'talking-head': 8,
  broadcast: 8,
  glsl: 9,
  shader: 9,
  custom: 9,
};

export const PALETTES: readonly PaletteDescriptor[] = BUILTIN_PALETTES.map(
  (p: { name: string; stops: number[][]; world?: unknown }, id: number) => ({
    id,
    name: p.name,
    slug: slugify(p.name),
    stops: p.stops.map((c) => [...c]),
    hasWorld: Boolean(p.world),
  }),
);

export const STINGERS: readonly StingerDescriptor[] = STINGER_DEFS.map(
  (s: { name: string; note: string; key: string }, bit: number) => ({
    bit,
    mask: 1 << bit,
    name: s.name,
    slug: slugify(s.name),
    note: s.note,
    key: s.key,
  }),
);

const STINGER_ALIASES: Record<string, number> = {
  invert: 0,
  flash: 1,
  'phosphor-flash': 1,
  zoom: 2,
  'zoom-burst': 2,
  glitch: 3,
  'scanline-glitch': 3,
  spin: 4,
  'camera-spin': 4,
  strobe: 5,
  'strobe-black': 5,
  solar: 6,
  solarize: 6,
  mosaic: 7,
  pixelate: 7,
  rgb: 8,
  'rgb-split': 8,
  'mir-x': 9,
  'mirror-x': 9,
  'mir-y': 10,
  'mirror-y': 10,
  smear: 11,
  'trail-max': 11,
  noise: 12,
  'white-noise': 12,
  hue: 13,
  'hue-rotate': 13,
  drop: 14,
  'beat-drop': 14,
};

export function discreteBucketByte(choiceIdx: number, count: number): number {
  const clamped = Math.max(0, Math.min(count - 1, Math.floor(choiceIdx)));
  return Math.min(255, Math.floor(((clamped + 0.5) * 256) / count));
}

export function decodeDiscreteIndex(rawByte: number, count: number): number {
  const b = Math.max(0, Math.min(255, Math.round(rawByte)));
  return Math.min(count - 1, (b * count) >> 8);
}

export function resolveScene(nameOrId: string | number): SceneDescriptor {
  if (typeof nameOrId === 'number') {
    const idx = Math.trunc(nameOrId);
    if (Number.isInteger(nameOrId) && idx >= 0 && idx < SCENES.length) {
      return SCENES[idx];
    }
    throw new VizardError('E_SCHEMA', `Unknown scene id: ${nameOrId} (expected 0..${SCENES.length - 1})`);
  }
  const key = slugify(String(nameOrId));
  if (/^\d+$/.test(key)) {
    return resolveScene(Number(key));
  }
  const exact = SCENES.find((s) => s.slug === key || s.name.toLowerCase() === nameOrId.toLowerCase());
  if (exact) return exact;
  if (key in SCENE_ALIASES) return SCENES[SCENE_ALIASES[key]];
  throw new VizardError('E_SCHEMA', `Unknown scene "${nameOrId}". Valid scenes: ${SCENES.map((s) => s.name).join(', ')}`);
}

export function resolvePalette(nameOrId: string | number): PaletteDescriptor {
  if (typeof nameOrId === 'number') {
    const idx = Math.trunc(nameOrId);
    if (Number.isInteger(nameOrId) && idx >= 0 && idx < PALETTES.length) {
      return PALETTES[idx];
    }
    throw new VizardError('E_SCHEMA', `Unknown palette id: ${nameOrId} (expected 0..${PALETTES.length - 1})`);
  }
  const key = slugify(String(nameOrId));
  if (/^\d+$/.test(key)) {
    return resolvePalette(Number(key));
  }
  const exact = PALETTES.find((p) => p.slug === key || p.name.toLowerCase() === nameOrId.toLowerCase());
  if (exact) return exact;
  const partial = PALETTES.find((p) => p.slug.includes(key));
  if (partial) return partial;
  throw new VizardError('E_SCHEMA', `Unknown palette "${nameOrId}". Valid palettes: ${PALETTES.map((p) => p.name).join(', ')}`);
}

export function resolveStingerMask(stingers: readonly (string | number)[] | undefined): number {
  if (!stingers || stingers.length === 0) return 0;
  let mask = 0;
  for (const item of stingers) {
    if (typeof item === 'number') {
      if (!Number.isInteger(item) || item < 0 || item >= STINGERS.length) {
        throw new VizardError('E_SCHEMA', `Invalid stinger index: ${item} (expected 0..${STINGERS.length - 1})`);
      }
      mask |= 1 << item;
      continue;
    }
    const key = slugify(item);
    if (key in STINGER_ALIASES) {
      mask |= 1 << STINGER_ALIASES[key];
      continue;
    }
    const found = STINGERS.find((s) => s.slug === key || s.name.toLowerCase() === item.toLowerCase());
    if (!found) {
      throw new VizardError('E_SCHEMA', `Unknown stinger "${item}". Valid stingers: ${STINGERS.map((s) => s.name).join(', ')}`);
    }
    mask |= found.mask;
  }
  return mask;
}

const PARAM_KEY_ALIASES: Record<string, string[]> = {
  adscreen: ['ad-screen', 'ad'],
  atmosphere: ['atmo'],
  background: ['bg'],
  troposphere: ['tropo'],
  viz: ['visualizer'],
};

function findParamIndex(scene: SceneDescriptor, key: string): number {
  const k = slugify(key);
  const kMatch = /^k([1-8])$/.exec(k) || /^knob-?([1-8])$/.exec(k) || /^u-?knob-?([1-8])$/.exec(k) || /^p([0-7])$/.exec(k);
  if (kMatch) {
    return k.startsWith('p') ? Number(kMatch[1]) : Number(kMatch[1]) - 1;
  }
  for (let i = 0; i < scene.paramLabels.length; i++) {
    const labelSlug = slugify(scene.paramLabels[i]);
    if (labelSlug === k || labelSlug.replace(/-/g, '') === k.replace(/-/g, '')) return i;
  }
  const compact = k.replace(/-/g, '');
  const alts = PARAM_KEY_ALIASES[compact] ?? [];
  for (const alt of alts) {
    for (let i = 0; i < scene.paramLabels.length; i++) {
      if (slugify(scene.paramLabels[i]) === alt) return i;
    }
  }
  throw new VizardError(
    'E_SCHEMA',
    `Unknown parameter "${key}" for scene "${scene.name}". Valid parameters: ${scene.paramLabels.join(', ')} (or k1..k8)`,
  );
}

function encodeZoomValue(val: number): number {
  // Accept 0..1 normalized, 0.5..2.0 multiplier, or 50..200 percentage
  if (val > 2.0 && val <= 200) {
    const norm = (val - 50) / 150;
    return Math.max(0, Math.min(255, Math.round(norm * 255)));
  }
  if (val > 1.0 && val <= 2.0) {
    const norm = (val - 0.5) / 1.5;
    return Math.max(0, Math.min(255, Math.round(norm * 255)));
  }
  return Math.max(0, Math.min(255, Math.round(Math.max(0, Math.min(1, val)) * 255)));
}

export function resolveSceneParams(
  sceneId: number,
  input?: Record<string, string | number> | readonly number[],
  baseParams: readonly number[] = DEFAULT_PARAMS,
  rawParams?: readonly number[],
): number[] {
  const scene = SCENES[sceneId];
  if (!scene) throw new VizardError('E_SCHEMA', `Invalid sceneId: ${sceneId}`);
  const out = baseParams.slice(0, 8).map((v) => Math.max(0, Math.min(255, Math.round(v))));
  while (out.length < 8) out.push(128);

  if (rawParams) {
    if (rawParams.length !== 8) {
      throw new VizardError('E_SCHEMA', `rawParams must have exactly 8 integers (got ${rawParams.length})`);
    }
    for (let i = 0; i < 8; i++) {
      const v = rawParams[i];
      if (!Number.isFinite(v) || v < 0 || v > 255) {
        throw new VizardError('E_SCHEMA', `rawParams[${i}] must be 0..255 (got ${v})`);
      }
      out[i] = Math.round(v);
    }
  }

  if (!input) return out;

  if (Array.isArray(input)) {
    if (input.length !== 8) {
      throw new VizardError('E_SCHEMA', `params array must have exactly 8 numbers (got ${input.length})`);
    }
    for (let i = 0; i < 8; i++) {
      const v = input[i];
      if (!Number.isFinite(v)) {
        throw new VizardError('E_SCHEMA', `params[${i}] must be a finite number`);
      }
      out[i] = v > 1 ? Math.max(0, Math.min(255, Math.round(v))) : Math.max(0, Math.min(255, Math.round(Math.max(0, v) * 255)));
    }
    return out;
  }

  for (const [key, val] of Object.entries(input)) {
    const idx = findParamIndex(scene, key);
    const discrete = scene.discreteOptions[idx];
    if (discrete) {
      if (typeof val === 'string') {
        const vk = slugify(val);
        const choiceIdx = discrete.findIndex((opt) => slugify(opt) === vk || opt.toLowerCase() === val.toLowerCase());
        if (choiceIdx < 0) {
          throw new VizardError(
            'E_SCHEMA',
            `Invalid option "${val}" for ${scene.name}.${scene.paramLabels[idx]}. Valid options: ${discrete.join(', ')}`,
          );
        }
        out[idx] = discreteBucketByte(choiceIdx, discrete.length);
      } else if (typeof val === 'number' && Number.isInteger(val) && val >= 0 && val < discrete.length) {
        out[idx] = discreteBucketByte(val, discrete.length);
      } else {
        throw new VizardError(
          'E_SCHEMA',
          `Invalid discrete value "${val}" for ${scene.name}.${scene.paramLabels[idx]}`,
        );
      }
    } else if (typeof val === 'number' && Number.isFinite(val)) {
      const labelSlug = slugify(scene.paramLabels[idx]);
      if (labelSlug === 'zoom' || labelSlug === 'scale') {
        out[idx] = encodeZoomValue(val);
      } else if (val > 1 && val <= 255) {
        out[idx] = Math.round(val);
      } else {
        out[idx] = Math.max(0, Math.min(255, Math.round(Math.max(0, Math.min(1, val)) * 255)));
      }
    } else {
      throw new VizardError(
        'E_SCHEMA',
        `Parameter ${scene.name}.${scene.paramLabels[idx]} expects a number (got ${typeof val})`,
      );
    }
  }

  return out;
}

export function formatSceneParam(sceneId: number, idx: number, rawVal: number): string {
  if (sceneId === 0) return formatLogoParam(idx, rawVal);
  if (sceneId === 6) return formatHorizonParam(idx, rawVal);
  if (sceneId === 7) return formatZenithParam(idx, rawVal);
  if (sceneId === 8) return formatTalkingHeadParam(idx, rawVal);
  return `${Math.round((Math.max(0, Math.min(255, rawVal)) / 255) * 100)}%`;
}

function buildFactoryPresets(): CuratedPreset[] {
  const allFactory = [
    ...HORIZON_FACTORY_PRESETS,
    ...ZENITH_FACTORY_PRESETS,
    ...TALKING_HEAD_FACTORY_PRESETS,
  ] as Array<{ slot: number; name: string; sceneId: number; paletteId: number; params: number[]; flags: number }>;

  const factoryEntries: CuratedPreset[] = allFactory.map((p) => ({
    name: p.name,
    slug: slugify(p.name),
    source: 'vizardfm-factory',
    slot: p.slot,
    sceneId: p.sceneId,
    sceneName: SCENES[p.sceneId].name,
    paletteId: p.paletteId,
    paletteName: PALETTES[p.paletteId].name,
    params: [...p.params],
    flags: p.flags,
    description: `VizardFM factory preset (${SCENES[p.sceneId].name} / ${PALETTES[p.paletteId].name})`,
  }));

  const curatedExtras: Array<{
    name: string;
    sceneId: number;
    paletteId: number;
    params: number[];
    flags: number;
    description: string;
  }> = [
    {
      name: 'Vizard Classic',
      sceneId: 0,
      paletteId: 13,
      params: [144, 144, 16, 176, 168, 128, 96, 128],
      flags: VIZ_FLAG.FX_TRAILS | VIZ_FLAG.BEAT_PUNCH,
      description: '5-bar D3 wizard-hat equalizer over a pulsing synth grid',
    },
    {
      name: 'Critter Orbits',
      sceneId: 1,
      paletteId: 10,
      params: [148, 136, 118, 192, 140, 128, 160, 112],
      flags: VIZ_FLAG.FX_TRAILS | VIZ_FLAG.BEAT_PUNCH | VIZ_FLAG.LFO_DRIFT,
      description: 'EYESY-inspired procedural orbits with bioluminescent zoom trails',
    },
    {
      name: 'Tektronix Lissajous',
      sceneId: 2,
      paletteId: 1,
      params: [96, 144, 128, 210, 92, 138, 180, 150],
      flags: VIZ_FLAG.FX_TRAILS | VIZ_FLAG.BEAT_PUNCH,
      description: 'P31 green phosphor X-Y oscilloscope with graticule and persistence',
    },
    {
      name: 'Atari Diamond Pulse',
      sceneId: 3,
      paletteId: 5,
      params: [144, 144, 168, 176, 132, 112, 160, 184],
      flags: VIZ_FLAG.FX_TRAILS | VIZ_FLAG.BEAT_PUNCH | (1 << VIZ_FLAG.SYM_SHIFT),
      description: 'Retro Atari C240 symmetrical pulsing diamonds in Miami Sunset',
    },
    {
      name: 'LZX Video Feedback',
      sceneId: 4,
      paletteId: 3,
      params: [152, 128, 108, 144, 196, 124, 136, 128],
      flags: VIZ_FLAG.FX_TRAILS | VIZ_FLAG.BEAT_PUNCH,
      description: 'Analog scanline warp and cyber-magenta posterized feedback',
    },
    {
      name: 'DX7 Operator Wireframe',
      sceneId: 5,
      paletteId: 0,
      params: [120, 164, 128, 172, 112, 140, 156, 180],
      flags: VIZ_FLAG.FX_TRAILS | VIZ_FLAG.BEAT_PUNCH,
      description: '3D-projected DX7 teal/olive carrier-modulator wireframe',
    },
    {
      name: 'Neon Ring Shader',
      sceneId: 9,
      paletteId: 20,
      params: [140, 112, 128, 160, 128, 128, 96, 128],
      flags: VIZ_FLAG.BEAT_PUNCH,
      description: 'Audio-reactive WebGL GLSL fragment shader rings',
    },
  ];

  const extraEntries: CuratedPreset[] = curatedExtras.map((p) => ({
    name: p.name,
    slug: slugify(p.name),
    source: 'agent-vizard',
    sceneId: p.sceneId,
    sceneName: SCENES[p.sceneId].name,
    paletteId: p.paletteId,
    paletteName: PALETTES[p.paletteId].name,
    params: [...p.params],
    flags: p.flags,
    description: p.description,
  }));

  return [...factoryEntries, ...extraEntries];
}

export const CURATED_PRESETS: readonly CuratedPreset[] = buildFactoryPresets();

export function resolvePreset(name: string): CuratedPreset {
  const key = slugify(name);
  const found = CURATED_PRESETS.find((p) => p.slug === key || p.name.toLowerCase() === name.toLowerCase());
  if (!found) {
    throw new VizardError(
      'E_SCHEMA',
      `Unknown preset "${name}". Valid presets: ${CURATED_PRESETS.map((p) => p.name).join(', ')}`,
    );
  }
  return found;
}
