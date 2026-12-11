// SPDX-License-Identifier: MPL-2.0
// VizardSource: render any vizard scene, palette or custom GLSL shader into a canvas from live audio and note
// events, for use as a texture or light source in another renderer (Phaser, three.js, a plain 2D canvas).
// Published at https://ehartye.github.io/agent-vizard/embed/vizard-source.js
//
//   import { VizardSource } from 'https://ehartye.github.io/agent-vizard/embed/vizard-source.js';
//   const viz = new VizardSource({ width: 320, height: 180, scene: 'EYESY Orbit', palette: 'Bioluminescent' });
//   viz.listen(someAudioNode);           // vizard's own 16-band FFT, RMS and onset analysis on that node
//   onNote(() => viz.pulse(0.8));        // or drive the beat from exact note events
//   function frame(t) { viz.render(t / 1000); texture.refresh(); requestAnimationFrame(frame); }

import {
  BUILTIN_PALETTES,
  DEFAULT_CUSTOM_GLSL,
  SCENE_NAMES,
  SCENE_PARAM_LABELS,
  STINGER_DEFS,
  VizEngine,
  samplePaletteRGB,
} from '../../vendor/vizardfm/bbs/src/renderer.js';
import { AudioHub } from '../../vendor/vizardfm/bbs/src/io.js';
import { VIZ_FLAG } from '../../vendor/vizardfm/bbs/src/protocol.js';
import { PARAM_KEY_ALIASES, SCENE_ALIASES, STINGER_ALIASES, discreteBucketByte, encodeZoomValue, slugify } from './name-tables.js';
import { LOGO_BG_NAMES, LOGO_COLOR_NAMES, LOGO_MOTION_NAMES, LOGO_STYLE_NAMES } from '../../vendor/vizardfm/bbs/src/scenes/logo.js';
import { HORIZON_BG_NAMES, HORIZON_LAND_NAMES, HORIZON_MAIN_NAMES, HORIZON_SKY_NAMES, HORIZON_VIZ_NAMES } from '../../vendor/vizardfm/bbs/src/scenes/horizon.js';
import { ZENITH_BG_NAMES, ZENITH_GROUND_NAMES, ZENITH_MAIN_NAMES, ZENITH_TROPO_NAMES, ZENITH_VIZ_NAMES } from '../../vendor/vizardfm/bbs/src/scenes/zenith.js';
import {
  TALKING_HEAD_AD_NAMES,
  TALKING_HEAD_ATMO_NAMES,
  TALKING_HEAD_BACKDROP_NAMES,
  TALKING_HEAD_DESK_NAMES,
  TALKING_HEAD_HOST_NAMES,
} from '../../vendor/vizardfm/bbs/src/scenes/talking_head.js';

export const SCENES = Object.freeze([...SCENE_NAMES]);
export const PALETTES = Object.freeze(BUILTIN_PALETTES.map((p) => p.name));
export const STINGERS = Object.freeze(STINGER_DEFS.map((s) => s.name));
export { DEFAULT_CUSTOM_GLSL };

const DISCRETE = {
  0: [LOGO_MOTION_NAMES, LOGO_COLOR_NAMES, LOGO_BG_NAMES, LOGO_STYLE_NAMES],
  6: [HORIZON_MAIN_NAMES, HORIZON_BG_NAMES, HORIZON_LAND_NAMES, HORIZON_SKY_NAMES, HORIZON_VIZ_NAMES],
  7: [ZENITH_MAIN_NAMES, ZENITH_BG_NAMES, ZENITH_TROPO_NAMES, ZENITH_GROUND_NAMES, ZENITH_VIZ_NAMES],
  8: [TALKING_HEAD_HOST_NAMES, TALKING_HEAD_DESK_NAMES, TALKING_HEAD_AD_NAMES, TALKING_HEAD_BACKDROP_NAMES, TALKING_HEAD_ATMO_NAMES],
};
const DEFAULT_PARAMS = [128, 128, 96, 160, 128, 128, 64, 128];
const clampByte = (v) => Math.max(0, Math.min(255, Math.round(v)));

// The resolvers below follow src/catalog/scenes.ts step for step (tests/browser-source.test.ts checks it).

/** Scene index from a name ('Tek P31 Scope', 'tek-p31-scope', an alias such as 'scope') or index. */
export function resolveScene(nameOrId) {
  if (typeof nameOrId === 'number') {
    if (Number.isInteger(nameOrId) && nameOrId >= 0 && nameOrId < SCENES.length) return nameOrId;
    throw new Error(`Unknown vizard scene id: ${nameOrId} (expected 0..${SCENES.length - 1})`);
  }
  const key = slugify(nameOrId);
  if (/^\d+$/.test(key)) return resolveScene(Number(key));
  const exact = SCENES.findIndex((n) => slugify(n) === key || n.toLowerCase() === String(nameOrId).toLowerCase());
  if (exact >= 0) return exact;
  if (key in SCENE_ALIASES) return SCENE_ALIASES[key];
  throw new Error(`Unknown vizard scene "${nameOrId}". Scenes: ${SCENES.join(', ')}`);
}

/** Palette index from a name, part of a name, or index. */
export function resolvePalette(nameOrId) {
  if (typeof nameOrId === 'number') {
    if (Number.isInteger(nameOrId) && nameOrId >= 0 && nameOrId < PALETTES.length) return nameOrId;
    throw new Error(`Unknown vizard palette id: ${nameOrId} (expected 0..${PALETTES.length - 1})`);
  }
  const key = slugify(nameOrId);
  if (/^\d+$/.test(key)) return resolvePalette(Number(key));
  const exact = PALETTES.findIndex((n) => slugify(n) === key || n.toLowerCase() === String(nameOrId).toLowerCase());
  if (exact >= 0) return exact;
  const partial = PALETTES.findIndex((n) => slugify(n).includes(key));
  if (partial >= 0) return partial;
  throw new Error(`Unknown vizard palette "${nameOrId}". Palettes: ${PALETTES.join(', ')}`);
}

function paramIndex(sceneId, key) {
  const labels = SCENE_PARAM_LABELS[sceneId];
  const k = slugify(key);
  const knob = /^k([1-8])$/.exec(k) || /^knob-?([1-8])$/.exec(k) || /^u-?knob-?([1-8])$/.exec(k) || /^p([0-7])$/.exec(k);
  if (knob) return k.startsWith('p') ? Number(knob[1]) : Number(knob[1]) - 1;
  for (let i = 0; i < labels.length; i++) {
    const l = slugify(labels[i]);
    if (l === k || l.replace(/-/g, '') === k.replace(/-/g, '')) return i;
  }
  for (const alt of PARAM_KEY_ALIASES[k.replace(/-/g, '')] ?? []) {
    const i = labels.findIndex((l) => slugify(l) === alt);
    if (i >= 0) return i;
  }
  throw new Error(`Unknown parameter "${key}" for ${SCENES[sceneId]}. Parameters: ${labels.join(', ')} (or k1..k8)`);
}

/**
 * Eight scene parameter bytes, exactly as a .vizard.json "params" value: an array of 8 (0..255, or 0..1
 * fractions) or an object keyed by parameter labels, aliases or k1..k8; discrete layers take option names
 * ({ main: 'Phoenix', ground: 'Mountains/Rivers' }); zoom and scale take 0..1, 0.5..2.0 or 50..200 (%).
 */
export function resolveParams(sceneId, input, base = DEFAULT_PARAMS) {
  const out = base.slice(0, 8).map(clampByte);
  while (out.length < 8) out.push(128);
  if (!input) return out;
  if (Array.isArray(input)) {
    if (input.length !== 8) throw new Error(`params array must have exactly 8 numbers (got ${input.length})`);
    input.forEach((v, i) => {
      if (!Number.isFinite(v)) throw new Error(`params[${i}] must be a finite number`);
      out[i] = v > 1 ? clampByte(v) : clampByte(Math.max(0, v) * 255);
    });
    return out;
  }
  const labels = SCENE_PARAM_LABELS[sceneId];
  const lists = DISCRETE[sceneId] ?? [];
  for (const [key, val] of Object.entries(input)) {
    const idx = paramIndex(sceneId, key);
    const options = lists[idx];
    if (options) {
      let choice = -1;
      if (typeof val === 'string') choice = options.findIndex((o) => slugify(o) === slugify(val) || o.toLowerCase() === val.toLowerCase());
      else if (Number.isInteger(val) && val >= 0 && val < options.length) choice = val;
      if (choice < 0) throw new Error(`Unknown option "${val}" for ${SCENES[sceneId]}.${labels[idx]}. Options: ${options.join(', ')}`);
      out[idx] = discreteBucketByte(choice, options.length);
    } else if (typeof val === 'number' && Number.isFinite(val)) {
      const l = slugify(labels[idx]);
      if (l === 'zoom' || l === 'scale') out[idx] = encodeZoomValue(val);
      else if (val > 1 && val <= 255) out[idx] = Math.round(val);
      else out[idx] = clampByte(Math.max(0, Math.min(1, val)) * 255);
    } else {
      throw new Error(`Parameter ${SCENES[sceneId]}.${labels[idx]} expects a number (got ${typeof val})`);
    }
  }
  return out;
}

/** Stinger bit mask from names ('RGB', 'Mir X'), aliases ('rgb-split', 'mirror-x') or indexes. */
export function stingerMask(names) {
  let mask = 0;
  for (const n of [].concat(names ?? [])) {
    if (typeof n === 'number') {
      if (!(Number.isInteger(n) && n >= 0 && n < STINGERS.length)) throw new Error(`Invalid vizard stinger index: ${n}`);
      mask |= 1 << n;
      continue;
    }
    const key = slugify(n);
    if (key in STINGER_ALIASES) {
      mask |= 1 << STINGER_ALIASES[key];
      continue;
    }
    const i = STINGERS.findIndex((s) => slugify(s) === key || s.toLowerCase() === String(n).toLowerCase());
    if (i < 0) throw new Error(`Unknown vizard stinger "${n}". Stingers: ${STINGERS.join(', ')}`);
    mask |= 1 << i;
  }
  return mask;
}

function encodeFlags({ trails = true, beatPunch = true, lfoDrift = false, symmetry = 'off' } = {}) {
  const sym = symmetry === '4-way' ? 2 : symmetry === '2-way' ? 1 : 0;
  return (trails ? VIZ_FLAG.FX_TRAILS : 0) | (beatPunch ? VIZ_FLAG.BEAT_PUNCH : 0) | (lfoDrift ? VIZ_FLAG.LFO_DRIFT : 0) | (sym << VIZ_FLAG.SYM_SHIFT);
}

export class VizardSource {
  /**
   * @param {{ width?: number, height?: number, canvas?: HTMLCanvasElement, scene?: string|number, palette?: string|number,
   *   params?: object|number[], flags?: { trails?: boolean, beatPunch?: boolean, lfoDrift?: boolean, symmetry?: 'off'|'2-way'|'4-way' },
   *   glsl?: string, bpm?: number }} [opts]
   */
  constructor(opts = {}) {
    this.canvas = opts.canvas ?? document.createElement('canvas');
    this.engine = new VizEngine(this.canvas);
    this.engine.dprCap = 1;
    this.resize(opts.width ?? 320, opts.height ?? 180);
    this.sceneId = resolveScene(opts.scene ?? 'Tek P31 Scope');
    this.paletteId = resolvePalette(opts.palette ?? 0);
    this.params = resolveParams(this.sceneId, opts.params);
    this.flags = encodeFlags(opts.flags);
    this.bpm = opts.bpm ?? 120;
    this.glslError = null;
    if (opts.glsl) this.setGlsl(opts.glsl);
    this.hub = null;
    this.bands = new Uint8Array(16);
    this.rms = 0;
    this.beatPulse = 0;
    this.pulseLevel = 0;
    this.timed = [];
    this.heldMask = 0;
    this.lastTime = 0;
  }

  /** Resize the render target (pixels). The scene keeps its state. */
  resize(width, height) {
    const w = Math.max(2, Math.round(width));
    const h = Math.max(2, Math.round(height));
    this.canvas.width = w;
    this.canvas.height = h;
    this.engine.glCanvas.width = w;
    this.engine.glCanvas.height = h;
  }

  /**
   * Analyse an audio node with vizard's own 16-band FFT, RMS and spectral-flux onset (the AudioHub the
   * Broadcast Playground uses). The node is only listened to; nothing is connected to the speakers.
   */
  listen(audioNode) {
    const hub = new AudioHub();
    const ctx = audioNode.context;
    hub.ctx = ctx;
    hub.fftAnalyser = ctx.createAnalyser();
    hub.fftAnalyser.fftSize = 2048;
    hub.fftAnalyser.smoothingTimeConstant = 0.55;
    hub.waveAnalyser = ctx.createAnalyser();
    hub.waveAnalyser.fftSize = 512;
    hub.fftFloatBins = new Float32Array(hub.fftAnalyser.frequencyBinCount);
    hub.waveBuf = new Float32Array(hub.waveAnalyser.fftSize);
    audioNode.connect(hub.fftAnalyser);
    audioNode.connect(hub.waveAnalyser);
    this.hub = hub;
    this.listened = audioNode;
    return this;
  }

  /** Switch scene, optionally with its parameters. */
  setScene(nameOrId, params) {
    this.sceneId = resolveScene(nameOrId);
    this.params = resolveParams(this.sceneId, params);
  }

  /** Crossfade to another palette (vizard fades palettes itself). */
  setPalette(nameOrId) {
    this.paletteId = resolvePalette(nameOrId);
  }

  setParams(params) {
    this.params = resolveParams(this.sceneId, params, this.params);
  }

  setFlags(flags) {
    this.flags = encodeFlags(flags);
  }

  /** Compile a Custom GLSL fragment shader (scene 'Custom GLSL Shader'). Returns { ok, error }. */
  setGlsl(source) {
    const ok = this.engine.compileCustomShader(source);
    this.glslError = ok ? null : this.engine.glError || 'compile failed';
    return { ok: !!ok, error: this.glslError };
  }

  /** Inject a beat from a note event (0..1). It decays like vizard's analysed beat pulse. */
  pulse(strength = 1) {
    this.pulseLevel = Math.max(this.pulseLevel, Math.round(Math.max(0, Math.min(1, strength)) * 255));
  }

  /** Fire stingers ('RGB', ['Mir X', 'Hue']) for a number of seconds. */
  stinger(names, seconds = 0.25) {
    this.timed.push({ mask: stingerMask(names), until: this.lastTime + seconds });
  }

  /** Hold stingers on (true) or release them (false) until changed. */
  hold(names, on = true) {
    const m = stingerMask(names);
    this.heldMask = on ? this.heldMask | m : this.heldMask & ~m;
  }

  /** RGB of the palette currently on screen at position t (0 dark .. 1 bright), for lights and tints. */
  paletteColor(t = 0.85) {
    const pal = this.engine.palCurStops ? { stops: this.engine.palCurStops } : BUILTIN_PALETTES[this.paletteId];
    return samplePaletteRGB(pal, t);
  }

  /** The analysis and beat used by the last frame: { bands (0..255 x16), rms, beatPulse }. */
  get state() {
    return { bands: this.bands, rms: this.rms, beatPulse: this.beatPulse };
  }

  /** Draw one frame at time timeSec. Call once per animation frame. */
  render(timeSec) {
    this.lastTime = timeSec;
    if (this.hub) {
      this.hub.analyze();
      this.bands.set(this.hub.bands);
      this.rms = this.hub.rms;
      this.beatPulse = this.hub.beatPulse;
    }
    this.beatPulse = Math.max(this.beatPulse, this.pulseLevel);
    this.pulseLevel = Math.floor(this.pulseLevel * 0.82);
    this.timed = this.timed.filter((s) => s.until > timeSec);
    const stingers = this.timed.reduce((m, s) => m | s.mask, this.heldMask);
    this.engine.render(
      {
        bands: this.bands,
        rms: this.rms,
        beatPulse: this.beatPulse,
        sceneId: this.sceneId,
        paletteId: this.paletteId,
        params: this.params,
        flags: this.flags,
        stingers,
        masterGain: 128,
        bpm: Math.round(this.bpm),
      },
      timeSec,
    );
    return this.state;
  }

  destroy() {
    if (this.hub && this.listened) {
      try {
        this.listened.disconnect(this.hub.fftAnalyser);
        this.listened.disconnect(this.hub.waveAnalyser);
      } catch {
        // already disconnected
      }
    }
    this.hub = null;
  }
}
