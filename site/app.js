// SPDX-License-Identifier: MPL-2.0
// Interactive Dual-Monitor Broadcast Playground controller for agent-vizard GitHub Pages.

import {
  BUILTIN_PALETTES,
  DEFAULT_CUSTOM_GLSL,
  SCENE_NAMES,
  SCENE_PARAM_LABELS,
  STINGER_DEFS,
  VizEngine,
} from './vendor/vizardfm/bbs/src/renderer.js';
import { AudioHub } from './vendor/vizardfm/bbs/src/io.js';
import { VIZ_FLAG, packTelemetry, sysexEncode } from './vendor/vizardfm/bbs/src/protocol.js';
import {
  LOGO_BG_NAMES,
  LOGO_COLOR_NAMES,
  LOGO_MOTION_NAMES,
  LOGO_STYLE_NAMES,
  formatLogoParam,
} from './vendor/vizardfm/bbs/src/scenes/logo.js';
import {
  HORIZON_BG_NAMES,
  HORIZON_FACTORY_PRESETS,
  HORIZON_LAND_NAMES,
  HORIZON_MAIN_NAMES,
  HORIZON_SKY_NAMES,
  HORIZON_VIZ_NAMES,
  formatHorizonParam,
} from './vendor/vizardfm/bbs/src/scenes/horizon.js';
import {
  ZENITH_BG_NAMES,
  ZENITH_FACTORY_PRESETS,
  ZENITH_GROUND_NAMES,
  ZENITH_MAIN_NAMES,
  ZENITH_TROPO_NAMES,
  ZENITH_VIZ_NAMES,
  formatZenithParam,
} from './vendor/vizardfm/bbs/src/scenes/zenith.js';
import {
  TALKING_HEAD_AD_NAMES,
  TALKING_HEAD_ATMO_NAMES,
  TALKING_HEAD_BACKDROP_NAMES,
  TALKING_HEAD_DESK_NAMES,
  TALKING_HEAD_FACTORY_PRESETS,
  TALKING_HEAD_HOST_NAMES,
  formatTalkingHeadParam,
} from './vendor/vizardfm/bbs/src/scenes/talking_head.js';
import { Output, Mp4OutputFormat, CanvasSource, BufferTarget } from './vendor/vizardfm/bbs/src/mediabunny.js';
import {
  SPRITE_STAGE_DISCRETE,
  SPRITE_STAGE_PARAM_LABELS,
  SpriteStageEngine,
  formatSpriteStageParam,
} from './sprite-stage.js';

const ALL_SCENE_NAMES = [...SCENE_NAMES, 'Agent Sprites Stage'];
const ALL_SCENE_PARAM_LABELS = [...SCENE_PARAM_LABELS, SPRITE_STAGE_PARAM_LABELS];

const FELUCCA_TRACKS = [
  { id: 'neon-groovebox', title: 'Neon Groovebox 909', meta: 'DRUM · FM6 · ANALOG · 124 BPM', bpm: 124, src: './assets/audio/neon-groovebox.mp3' },
  { id: 'pocket-chiptune', title: 'Pocket Chiptune', meta: 'LOFI · TRIO · NOISE · 134 BPM', bpm: 134, src: './assets/audio/pocket-chiptune.mp3' },
  { id: 'midnight-acid', title: 'Midnight Acid 303', meta: 'ANALOG · TRIO · PHASE · 126 BPM', bpm: 126, src: './assets/audio/midnight-acid.mp3' },
  { id: 'silk-road-resonator', title: 'Silk Road Resonator', meta: 'PHYS · WHEEL · FM6 · 108 BPM', bpm: 108, src: './assets/audio/silk-road-resonator.mp3' },
];

const DISCRETE_BY_SCENE = {
  0: { 0: LOGO_MOTION_NAMES, 1: LOGO_COLOR_NAMES, 2: LOGO_BG_NAMES, 3: LOGO_STYLE_NAMES },
  6: { 0: HORIZON_MAIN_NAMES, 1: HORIZON_BG_NAMES, 2: HORIZON_LAND_NAMES, 3: HORIZON_SKY_NAMES, 4: HORIZON_VIZ_NAMES },
  7: { 0: ZENITH_MAIN_NAMES, 1: ZENITH_BG_NAMES, 2: ZENITH_TROPO_NAMES, 3: ZENITH_GROUND_NAMES, 4: ZENITH_VIZ_NAMES },
  8: { 0: TALKING_HEAD_HOST_NAMES, 1: TALKING_HEAD_DESK_NAMES, 2: TALKING_HEAD_AD_NAMES, 3: TALKING_HEAD_BACKDROP_NAMES, 4: TALKING_HEAD_ATMO_NAMES },
  10: SPRITE_STAGE_DISCRETE,
};

const ALL_PRESETS = [
  { name: 'Last Train × Tessel (agent-sprites)', sceneId: 10, paletteId: 20, params: [32, 32, 24, 32, 128, 190, 140, 100], flags: VIZ_FLAG.BEAT_PUNCH },
  { name: 'Dusk Shrine × Firefly Lamp (agent-sprites)', sceneId: 10, paletteId: 15, params: [96, 32, 76, 160, 118, 210, 165, 100], flags: VIZ_FLAG.BEAT_PUNCH },
  { name: 'Marmalade Morning (agent-sprites)', sceneId: 10, paletteId: 14, params: [160, 224, 180, 32, 128, 175, 110, 90], flags: VIZ_FLAG.BEAT_PUNCH },
  ...HORIZON_FACTORY_PRESETS,
  ...ZENITH_FACTORY_PRESETS,
  ...TALKING_HEAD_FACTORY_PRESETS,
  { name: 'Vizard Classic', sceneId: 0, paletteId: 13, params: [144, 144, 16, 176, 168, 128, 96, 128], flags: VIZ_FLAG.FX_TRAILS | VIZ_FLAG.BEAT_PUNCH },
  { name: 'Tektronix Lissajous', sceneId: 2, paletteId: 1, params: [96, 144, 128, 210, 92, 138, 180, 150], flags: VIZ_FLAG.FX_TRAILS | VIZ_FLAG.BEAT_PUNCH },
  { name: 'DX7 Wireframe', sceneId: 5, paletteId: 0, params: [120, 164, 128, 172, 112, 140, 156, 180], flags: VIZ_FLAG.FX_TRAILS | VIZ_FLAG.BEAT_PUNCH },
  { name: 'Neon Ring Shader', sceneId: 9, paletteId: 20, params: [140, 112, 128, 160, 128, 128, 96, 128], flags: VIZ_FLAG.BEAT_PUNCH },
];

const $ = (id) => document.getElementById(id);
const canvas = $('viz-canvas');
const bezel = $('crt-bezel');
const specCvs = $('spectrum-canvas');
const specCtx = specCvs.getContext('2d');
const waveCvs = $('wave-canvas');
const statusText = $('status-text');
const hudToast = $('hud-toast');
const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

const engine = new VizEngine(canvas);
engine.dprCap = 1;
const spriteStage = new SpriteStageEngine('./assets/sprites');
const audio = new AudioHub();

const state = {
  bands: new Uint8Array(16),
  rms: 0,
  beatPulse: 0,
  sceneId: 6,
  paletteId: 20,
  params: [217, 166, 71, 184, 184, 140, 216, 128], // Capybara / Bird Flocks / City / Alien Ship / 3D Tunnel
  flags: VIZ_FLAG.FX_TRAILS | VIZ_FLAG.BEAT_PUNCH,
  stingers: 0,
  masterGain: 140,
  bpm: 120,
};

let monitorMode = 'fm1';
let audioActive = false;
let groovePlaying = false;
let toastTimer = 0;

function showHud(msg) {
  hudToast.textContent = msg;
  hudToast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => hudToast.classList.remove('show'), 1500);
}

function formatParam(sceneId, idx, rawVal) {
  if (sceneId === 0) return formatLogoParam(idx, rawVal);
  if (sceneId === 6) return formatHorizonParam(idx, rawVal);
  if (sceneId === 7) return formatZenithParam(idx, rawVal);
  if (sceneId === 8) return formatTalkingHeadParam(idx, rawVal);
  if (sceneId === 10) return formatSpriteStageParam(idx, rawVal);
  return `${Math.round((rawVal / 255) * 100)}%`;
}

function applyMonitorMode(mode) {
  monitorMode = mode;
  bezel.classList.remove('fm1', 'hd', 'vert');
  bezel.classList.add(mode);
  $('mode-fm1').classList.toggle('active', mode === 'fm1');
  $('mode-hd').classList.toggle('active', mode === 'hd');
  $('mode-vert').classList.toggle('active', mode === 'vert');
  const [w, h] = mode === 'fm1' ? [240, 240] : mode === 'vert' ? [360, 640] : [960, 540];
  canvas.width = w;
  canvas.height = h;
  engine.glCanvas.width = w;
  engine.glCanvas.height = h;
  updateJsonPreview();
}

function buildExportProject() {
  const discrete = DISCRETE_BY_SCENE[state.sceneId] || {};
  const namedParams = {};
  ALL_SCENE_PARAM_LABELS[state.sceneId].forEach((lbl, idx) => {
    const opts = discrete[idx];
    const key = lbl.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    if (opts) {
      namedParams[key] = opts[Math.min(opts.length - 1, (state.params[idx] * opts.length) >> 8)];
    } else {
      namedParams[key] = Math.round((state.params[idx] / 255) * 100) / 100;
    }
  });
  const symIdx = (state.flags & VIZ_FLAG.SYM_MASK) >> VIZ_FLAG.SYM_SHIFT;
  return {
    schema: 'vizard/project@1',
    title: `${ALL_SCENE_NAMES[state.sceneId]} — ${BUILTIN_PALETTES[state.paletteId].name}`,
    audio: { synthetic: { pattern: 'four-on-the-floor', bpm: state.bpm, durationSec: 8 }, masterGain: 1.1 },
    canvas: { preset: monitorMode === 'fm1' ? 'fm1-4x' : monitorMode === 'vert' ? 'vertical-hd' : '720p', fps: 60, seed: 1337 },
    patch: {
      scene: ALL_SCENE_NAMES[state.sceneId],
      palette: BUILTIN_PALETTES[state.paletteId].name,
      params: namedParams,
      flags: {
        trails: Boolean(state.flags & VIZ_FLAG.FX_TRAILS),
        beatPunch: Boolean(state.flags & VIZ_FLAG.BEAT_PUNCH),
        lfoDrift: Boolean(state.flags & VIZ_FLAG.LFO_DRIFT),
        symmetry: symIdx === 2 ? '4-way' : symIdx === 1 ? '2-way' : 'off',
      },
      ...(state.sceneId === 9 ? { glsl: $('glsl-editor').value } : {}),
    },
  };
}

function updateJsonPreview() {
  $('json-preview').textContent = JSON.stringify(buildExportProject(), null, 2);
}

function renderSceneButtons() {
  const grid = $('scene-grid');
  grid.innerHTML = '';
  ALL_SCENE_NAMES.forEach((name, id) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'scene-btn' + (id === state.sceneId ? ' active' : '');
    b.textContent = `${id}. ${name}`;
    b.onclick = () => {
      state.sceneId = id;
      $('active-scene-readout').textContent = name;
      $('glsl-module').hidden = id !== 9;
      renderSceneButtons();
      renderParamGrid();
      updateJsonPreview();
      showHud(`SCENE: ${name}`);
    };
    grid.appendChild(b);
  });
}

function renderParamGrid() {
  const grid = $('param-grid');
  grid.innerHTML = '';
  const labels = ALL_SCENE_PARAM_LABELS[state.sceneId];
  const discrete = DISCRETE_BY_SCENE[state.sceneId] || {};
  labels.forEach((label, idx) => {
    const cell = document.createElement('div');
    cell.className = 'param-cell';
    const head = document.createElement('div');
    head.className = 'param-head';
    const lblSpan = document.createElement('span');
    lblSpan.textContent = label;
    const valSpan = document.createElement('span');
    valSpan.className = 'val';
    valSpan.textContent = formatParam(state.sceneId, idx, state.params[idx]);
    head.append(lblSpan, valSpan);
    cell.appendChild(head);

    const opts = discrete[idx];
    if (opts) {
      const sel = document.createElement('select');
      sel.className = 'select-input';
      opts.forEach((optName, oi) => {
        const o = document.createElement('option');
        o.value = String(Math.min(255, Math.floor(((oi + 0.5) * 256) / opts.length)));
        o.textContent = optName;
        sel.appendChild(o);
      });
      sel.selectedIndex = Math.min(opts.length - 1, (state.params[idx] * opts.length) >> 8);
      sel.onchange = () => {
        state.params[idx] = Number(sel.value);
        valSpan.textContent = formatParam(state.sceneId, idx, state.params[idx]);
        updateJsonPreview();
        showHud(`${label}: ${valSpan.textContent}`);
      };
      cell.appendChild(sel);
    } else {
      const inp = document.createElement('input');
      inp.type = 'range';
      inp.min = '0';
      inp.max = '255';
      inp.value = String(state.params[idx]);
      inp.oninput = () => {
        state.params[idx] = Number(inp.value);
        valSpan.textContent = formatParam(state.sceneId, idx, state.params[idx]);
        updateJsonPreview();
      };
      cell.appendChild(inp);
    }
    grid.appendChild(cell);
  });
}

function renderPaletteGrid() {
  const grid = $('palette-grid');
  grid.innerHTML = '';
  BUILTIN_PALETTES.forEach((pal, id) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pal-swatch' + (id === state.paletteId ? ' active' : '');
    b.title = pal.name;
    b.setAttribute('aria-label', pal.name);
    const stops = pal.stops.map((c) => `rgb(${c[0]},${c[1]},${c[2]})`).join(', ');
    b.style.background = `linear-gradient(135deg, ${stops})`;
    b.onclick = () => {
      state.paletteId = id;
      $('palette-name').textContent = pal.name;
      renderPaletteGrid();
      updateJsonPreview();
      showHud(`PALETTE: ${pal.name}`);
    };
    grid.appendChild(b);
  });
}

function renderStingers() {
  const grid = $('stinger-grid');
  grid.innerHTML = '';
  STINGER_DEFS.forEach((st, bit) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'stinger-pad';
    b.dataset.bit = String(bit);
    b.innerHTML = `<span>${st.name}</span><span class="keycap">${st.key}</span>`;
    const mask = 1 << bit;
    const on = () => { state.stingers |= mask; b.classList.add('active'); };
    const off = () => { state.stingers &= ~mask; b.classList.remove('active'); };
    b.onpointerdown = on;
    b.onpointerup = off;
    b.onpointerleave = off;
    grid.appendChild(b);
  });
}

// Presets dropdown
const selPreset = $('sel-preset');
ALL_PRESETS.forEach((p, idx) => {
  const o = document.createElement('option');
  o.value = String(idx);
  o.textContent = `${p.name} (${ALL_SCENE_NAMES[p.sceneId]})`;
  selPreset.appendChild(o);
});
selPreset.onchange = () => {
  const p = ALL_PRESETS[Number(selPreset.value)];
  if (!p) return;
  state.sceneId = p.sceneId;
  state.paletteId = p.paletteId;
  state.params = [...p.params];
  state.flags = p.flags;
  $('active-scene-readout').textContent = ALL_SCENE_NAMES[state.sceneId];
  $('palette-name').textContent = BUILTIN_PALETTES[state.paletteId].name;
  $('glsl-module').hidden = state.sceneId !== 9;
  renderSceneButtons();
  renderParamGrid();
  renderPaletteGrid();
  updateJsonPreview();
  showHud(`PRESET: ${p.name}`);
};

// Agent Felucca Synth Audio Deck + Try Agent Sprites Stage button
let activeFeluccaId = null;
const feluccaGrid = $('felucca-track-grid');
FELUCCA_TRACKS.forEach((tr) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'track-btn';
  b.dataset.trackId = tr.id;
  b.innerHTML = `<strong>${tr.title}</strong><span>${tr.meta}</span>`;
  b.onclick = () => {
    if (activeFeluccaId === tr.id && !userAudio.paused) {
      userAudio.pause();
      activeFeluccaId = null;
      audioActive = false;
      b.classList.remove('active');
      statusText.textContent = 'Paused';
      return;
    }
    audio.stopSource();
    groovePlaying = false;
    $('btn-groove').textContent = 'Play FM Groove';
    document.querySelectorAll('.track-btn').forEach((el) => el.classList.remove('active'));
    b.classList.add('active');
    activeFeluccaId = tr.id;
    userAudio.loop = true;
    userAudio.src = tr.src;
    $('audio-player-wrap').hidden = false;
    if (!userAudioWired) {
      audio.ensureContext();
      const src = audio.ctx.createMediaElementSource(userAudio);
      audio.connectNode(src, true);
      userAudioWired = true;
    } else if (audio.ctx?.state === 'suspended') {
      audio.ctx.resume();
    }
    userAudio.play().catch(() => {});
    audioActive = true;
    state.bpm = tr.bpm;
    statusText.textContent = `agent-felucca: ${tr.title}`;
    showHud(`FELUCCA: ${tr.title}`);
  };
  feluccaGrid.appendChild(b);
});

$('btn-try-sprites').onclick = () => {
  selPreset.value = '0';
  selPreset.dispatchEvent(new Event('change'));
};

// Monitor modes & flags
$('mode-fm1').onclick = () => applyMonitorMode('fm1');
$('mode-hd').onclick = () => applyMonitorMode('hd');
$('mode-vert').onclick = () => applyMonitorMode('vert');
$('mode-scanlines').onclick = (e) => { bezel.classList.toggle('scanlines'); e.target.classList.toggle('active'); };
$('mode-theater').onclick = () => document.body.classList.toggle('theater-mode');

$('flag-trails').onclick = (e) => { state.flags ^= VIZ_FLAG.FX_TRAILS; e.target.classList.toggle('active'); updateJsonPreview(); };
$('flag-beat').onclick = (e) => { state.flags ^= VIZ_FLAG.BEAT_PUNCH; e.target.classList.toggle('active'); updateJsonPreview(); };
$('flag-lfo').onclick = (e) => { state.flags ^= VIZ_FLAG.LFO_DRIFT; e.target.classList.toggle('active'); updateJsonPreview(); };
$('flag-freeze').onclick = (e) => { state.flags ^= VIZ_FLAG.FREEZE; e.target.classList.toggle('active'); };
$('flag-sym').onclick = (e) => {
  const cur = (state.flags & VIZ_FLAG.SYM_MASK) >> VIZ_FLAG.SYM_SHIFT;
  const next = (cur + 1) % 3;
  state.flags = (state.flags & ~VIZ_FLAG.SYM_MASK) | (next << VIZ_FLAG.SYM_SHIFT);
  e.target.textContent = next === 0 ? 'Sym: Off' : next === 1 ? 'Sym: 2-Way' : 'Sym: 4-Way';
  e.target.classList.toggle('active', next > 0);
  updateJsonPreview();
};

$('btn-rand').onclick = () => {
  state.paletteId = Math.floor(Math.random() * BUILTIN_PALETTES.length);
  for (let i = 0; i < 8; i++) state.params[i] = Math.floor(Math.random() * 256);
  $('palette-name').textContent = BUILTIN_PALETTES[state.paletteId].name;
  renderParamGrid();
  renderPaletteGrid();
  updateJsonPreview();
  showHud('Randomized patch');
};

// GLSL editor
$('glsl-editor').value = DEFAULT_CUSTOM_GLSL;
$('btn-compile-glsl').onclick = () => {
  const ok = engine.compileCustomShader($('glsl-editor').value);
  $('glsl-status').textContent = ok ? 'Compiled OK' : `Error: ${engine.glError}`;
  updateJsonPreview();
};

// JSON copy & download
$('btn-copy-json').onclick = async () => {
  await navigator.clipboard?.writeText($('json-preview').textContent);
  showHud('Copied .vizard.json');
};
$('btn-dl-json').onclick = () => {
  const blob = new Blob([$('json-preview').textContent + '\n'], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'scene.vizard.json';
  a.click();
};

// Audio sources
$('btn-groove').onclick = (e) => {
  if (!groovePlaying) {
    audio.startTestSynth();
    groovePlaying = true;
    audioActive = true;
    e.target.textContent = 'Stop Groove';
    statusText.textContent = 'FM Groove (120 BPM)';
  } else {
    audio.stopSource();
    groovePlaying = false;
    audioActive = false;
    e.target.textContent = 'Play FM Groove';
    statusText.textContent = 'Idle';
  }
};

const userAudio = $('user-audio');
let userAudioWired = false;
$('file-audio').onchange = (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  audio.stopSource();
  groovePlaying = false;
  $('btn-groove').textContent = 'Play FM Groove';
  userAudio.src = URL.createObjectURL(file);
  $('audio-player-wrap').hidden = false;
  userAudio.play();
  if (!userAudioWired) {
    audio.ensureContext();
    const src = audio.ctx.createMediaElementSource(userAudio);
    audio.connectNode(src, true);
    userAudioWired = true;
  }
  audioActive = true;
  statusText.textContent = `Playing: ${file.name}`;
};

$('btn-mic').onclick = async () => {
  try {
    await audio.startMicOrUsb();
    audioActive = true;
    statusText.textContent = 'Live Mic / USB Audio';
  } catch (err) {
    statusText.textContent = err.message;
  }
};

// WebMIDI FM-1 output
let midiOut = null;
let midiSeq = 0;
$('btn-midi').onclick = async () => {
  if (!navigator.requestMIDIAccess) { statusText.textContent = 'WebMIDI unavailable'; return; }
  try {
    const access = await navigator.requestMIDIAccess({ sysex: true });
    for (const out of access.outputs.values()) { midiOut = out; break; }
    statusText.textContent = midiOut ? `MIDI: ${midiOut.name}` : 'No MIDI outputs';
  } catch (err) {
    statusText.textContent = `MIDI error: ${err.message}`;
  }
};

// In-browser Mediabunny MP4 recorder
let recOut = null, recVid = null, recFrame = 0;
$('btn-rec').onclick = async (e) => {
  if (!recOut) {
    try {
      recOut = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
      recVid = new CanvasSource(canvas, { codec: 'avc', bitrate: 10_000_000, fps: 60 });
      recOut.addVideoTrack(recVid);
      await recOut.start();
      recFrame = 0;
      e.target.classList.add('active');
      e.target.textContent = 'Stop MP4';
      $('master-tally').classList.add('recording');
      statusText.textContent = 'Recording MP4…';
    } catch (err) {
      recOut = null; recVid = null;
      statusText.textContent = `MP4 unavailable: ${err.message}`;
    }
  } else {
    const out = recOut; recOut = null; recVid = null;
    e.target.classList.remove('active');
    e.target.textContent = 'Record MP4';
    $('master-tally').classList.remove('recording');
    await out.finalize();
    const blob = new Blob([out.target.buffer], { type: 'video/mp4' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'agent-vizard.mp4';
    a.click();
    statusText.textContent = `Saved MP4 (${Math.round(blob.size / 1024)} KB)`;
  }
};

// Keyboard VJ stingers + G theater toggle
const keyMap = new Map(STINGER_DEFS.map((s, bit) => [s.key.toLowerCase(), bit]));
window.addEventListener('keydown', (e) => {
  if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  if (k === 'g') { document.body.classList.toggle('theater-mode'); return; }
  if (keyMap.has(k)) {
    const bit = keyMap.get(k);
    state.stingers |= (1 << bit);
    document.querySelector(`.stinger-pad[data-bit="${bit}"]`)?.classList.add('active');
  }
});
window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if (keyMap.has(k)) {
    const bit = keyMap.get(k);
    state.stingers &= ~(1 << bit);
    document.querySelector(`.stinger-pad[data-bit="${bit}"]`)?.classList.remove('active');
  }
});

// Init UI
applyMonitorMode('fm1');
renderSceneButtons();
renderParamGrid();
renderPaletteGrid();
renderStingers();
updateJsonPreview();

const tStart = performance.now();
function drawSpectrum(bands) {
  const W = specCvs.width, H = specCvs.height;
  specCtx.fillStyle = '#090c10';
  specCtx.fillRect(0, 0, W, H);
  const bw = Math.floor(W / 16) - 2;
  for (let i = 0; i < 16; i++) {
    const h = Math.max(2, Math.round((bands[i] / 255) * (H - 4)));
    specCtx.fillStyle = i < 5 ? '#52f2c8' : i < 11 ? '#38bdf8' : '#ff9f38';
    specCtx.fillRect(i * (bw + 2) + 2, H - h - 2, bw, h);
  }
}

function tick() {
  const now = performance.now();
  const tSec = (now - tStart) / 1000;
  if (audioActive) {
    audio.analyze(now);
    state.bands.set(audio.bands);
    state.rms = audio.rms;
    state.beatPulse = audio.beatPulse;
    state.bpm = audio.detectedBpm || 120;
    audio.drawWaveformMonitor(waveCvs, -45);
  } else {
    // Gentle idle animation unless reduced-motion is requested
    const amp = reducedMotion ? 0 : 1;
    for (let i = 0; i < 16; i++) {
      state.bands[i] = Math.round(28 + amp * 34 * Math.max(0, Math.sin(tSec * 2.1 + i * 0.42)));
    }
    state.rms = Math.round(42 + amp * 24 * Math.sin(tSec * 1.6));
    state.beatPulse = amp && Math.sin(tSec * Math.PI * 2) > 0.94 ? 140 : 0;
  }

  if (state.sceneId === 10) {
    if (!(state.flags & VIZ_FLAG.FREEZE)) {
      const pal = BUILTIN_PALETTES[state.paletteId % BUILTIN_PALETTES.length];
      const palCss = (t, a = 1) => {
        const s = pal.stops;
        const pos = Math.max(0, Math.min(1, t)) * (s.length - 1);
        const i0 = Math.min(s.length - 2, Math.floor(pos));
        const f = pos - i0;
        const r = (s[i0][0] + (s[i0 + 1][0] - s[i0][0]) * f) | 0;
        const g = (s[i0][1] + (s[i0 + 1][1] - s[i0][1]) * f) | 0;
        const b = (s[i0][2] + (s[i0 + 1][2] - s[i0][2]) * f) | 0;
        return `rgba(${r},${g},${b},${a})`;
      };
      const gain = (state.masterGain ?? 128) / 128;
      const bandsNorm = Array.from(state.bands, (b) => Math.min(1, (b / 255) * gain));
      const beatNorm = (state.stingers & (1 << 14)) ? 1 : (state.beatPulse / 255);
      spriteStage.render(engine.ctx, canvas.width, canvas.height, palCss, state, bandsNorm, beatNorm, state.params, tSec, pal);
      engine.applyStingers(engine.ctx, canvas.width, canvas.height, pal, state.stingers);
    }
  } else {
    engine.render(state, tSec);
  }
  drawSpectrum(state.bands);

  const mins = String(Math.floor(tSec / 60)).padStart(2, '0');
  const secs = String(Math.floor(tSec % 60)).padStart(2, '0');
  const frms = String(Math.floor((tSec % 1) * 60)).padStart(2, '0');
  $('readout-time').textContent = `${mins}:${secs}:${frms}`;
  $('readout-bpm').textContent = String(state.bpm);
  $('readout-beat').textContent = String(state.beatPulse);
  $('readout-db').textContent = `${(audioActive ? audio.rmsDb : -24).toFixed(1)} dBFS`;

  if (recVid) recVid.add(recFrame++ / 60, 1 / 60);
  if (midiOut && (midiSeq % 2 === 0)) {
    midiOut.send(sysexEncode(packTelemetry(midiSeq, state, recOut ? 2 : 0, audio.rmsDb, state.bpm, 0x07)));
  }
  midiSeq++;

  if (!reducedMotion || audioActive) {
    requestAnimationFrame(tick);
  }
}

requestAnimationFrame(tick);
