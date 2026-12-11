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
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const bucket = (i, n) => Math.min(255, Math.floor(((i + 0.5) * 256) / n));
const clampByte = (v) => Math.max(0, Math.min(255, Math.round(v)));

/** Scene index from a name ('Tek P31 Scope', 'tek-p31-scope') or index. Unknown names throw with the list. */
export function resolveScene(nameOrId) {
  if (typeof nameOrId === 'number' && Number.isInteger(nameOrId) && nameOrId >= 0 && nameOrId < SCENES.length) return nameOrId;
  const i = SCENES.findIndex((n) => slug(n) === slug(nameOrId));
  if (i < 0) throw new Error(`Unknown vizard scene "${nameOrId}". Scenes: ${SCENES.join(', ')}`);
  return i;
}

/** Palette index from a name or index. */
export function resolvePalette(nameOrId) {
  if (typeof nameOrId === 'number' && Number.isInteger(nameOrId) && nameOrId >= 0 && nameOrId < PALETTES.length) return nameOrId;
  const i = PALETTES.findIndex((n) => slug(n) === slug(nameOrId));
  if (i < 0) throw new Error(`Unknown vizard palette "${nameOrId}". Palettes: ${PALETTES.join(', ')}`);
  return i;
}

/**
 * Eight scene parameter bytes from an array (0..255, or 0..1 fractions) or an object keyed by the scene's
 * parameter labels; discrete layers take their option names ({ main: 'Phoenix', ground: 'Mountains/Rivers' }).
 */
export function resolveParams(sceneId, input, base = DEFAULT_PARAMS) {
  const out = base.slice(0, 8).map(clampByte);
  if (!input) return out;
  if (Array.isArray(input)) {
    input.slice(0, 8).forEach((v, i) => {
      out[i] = v > 1 ? clampByte(v) : clampByte(Math.max(0, v) * 255);
    });
    return out;
  }
  const labels = SCENE_PARAM_LABELS[sceneId];
  const lists = DISCRETE[sceneId] ?? [];
  for (const [key, val] of Object.entries(input)) {
    const k = slug(key);
    const knob = /^k([1-8])$/.exec(k);
    const idx = knob ? Number(knob[1]) - 1 : labels.findIndex((l) => slug(l) === k || slug(l).replace(/-/g, '') === k.replace(/-/g, ''));
    if (idx < 0) throw new Error(`Unknown parameter "${key}" for ${SCENES[sceneId]}. Parameters: ${labels.join(', ')}`);
    const options = lists[idx];
    if (options) {
      const choice = typeof val === 'number' ? val : options.findIndex((o) => slug(o) === slug(val));
      if (!(choice >= 0 && choice < options.length)) {
        throw new Error(`Unknown option "${val}" for ${SCENES[sceneId]}.${labels[idx]}. Options: ${options.join(', ')}`);
      }
      out[idx] = bucket(choice, options.length);
    } else {
      out[idx] = val > 1 ? clampByte(val) : clampByte(Math.max(0, val) * 255);
    }
  }
  return out;
}

/** Stinger bit mask from names ('RGB', 'Mir X') or indexes. */
export function stingerMask(names) {
  let mask = 0;
  for (const n of [].concat(names ?? [])) {
    const i = typeof n === 'number' ? n : STINGERS.findIndex((s) => slug(s) === slug(n));
    if (!(i >= 0 && i < STINGERS.length)) throw new Error(`Unknown vizard stinger "${n}". Stingers: ${STINGERS.join(', ')}`);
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
