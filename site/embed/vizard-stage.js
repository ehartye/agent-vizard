// SPDX-License-Identifier: MPL-2.0
// Embeddable cross-origin FM-1 / HD audio-reactive Vizard visual stage for host web apps (e.g. agent-felucca).
// Published at https://ehartye.github.io/agent-vizard/embed/vizard-stage.js

import {
  BUILTIN_PALETTES,
  SCENE_NAMES,
  STINGER_DEFS,
  VizEngine,
} from '../vendor/vizardfm/bbs/src/renderer.js';
import { VIZ_FLAG } from '../vendor/vizardfm/bbs/src/protocol.js';
import { HORIZON_FACTORY_PRESETS } from '../vendor/vizardfm/bbs/src/scenes/horizon.js';
import { ZENITH_FACTORY_PRESETS } from '../vendor/vizardfm/bbs/src/scenes/zenith.js';
import { TALKING_HEAD_FACTORY_PRESETS } from '../vendor/vizardfm/bbs/src/scenes/talking_head.js';

const PRESETS = [
  ...HORIZON_FACTORY_PRESETS,
  ...ZENITH_FACTORY_PRESETS,
  ...TALKING_HEAD_FACTORY_PRESETS,
];

const EMBED_CSS = `
  .vz-embed { background:#171b21; color:#e8eef5; border:1px solid #343d4b; border-radius:12px; padding:12px; font-family:system-ui,-apple-system,sans-serif; display:flex; flex-direction:column; gap:10px; }
  .vz-embed-head { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; }
  .vz-embed-title { font-size:12px; font-weight:700; letter-spacing:0.08em; text-transform:uppercase; color:#52f2c8; display:flex; align-items:center; gap:6px; }
  .vz-embed-led { width:8px; height:8px; border-radius:50%; background:#52f2c8; box-shadow:0 0 8px #52f2c8; }
  .vz-embed-link { font-size:11px; color:#93a1b5; text-decoration:none; border:1px solid #343d4b; padding:3px 8px; border-radius:999px; }
  .vz-embed-link:hover { color:#52f2c8; border-color:#52f2c8; }
  .vz-embed-body { display:flex; flex-wrap:wrap; gap:12px; align-items:center; }
  .vz-bezel { background:#090c10; border:2px solid #343d4b; border-radius:12px; padding:8px; width:256px; height:256px; flex:0 0 auto; box-shadow:inset 0 0 14px rgba(0,0,0,0.85); }
  .vz-bezel.wide { width:100%; max-width:560px; height:315px; padding:4px; }
  .vz-bezel canvas { width:100%; height:100%; display:block; image-rendering:pixelated; border-radius:6px; }
  .vz-controls { flex:1 1 200px; display:flex; flex-direction:column; gap:8px; }
  .vz-row { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
  .vz-controls select, .vz-controls button { background:#242a33; color:#e8eef5; border:1px solid #343d4b; border-radius:6px; padding:5px 8px; font-size:12px; cursor:pointer; }
  .vz-controls select:hover, .vz-controls button:hover { border-color:#52f2c8; }
  .vz-controls button.active { background:#52f2c8; color:#091014; border-color:#52f2c8; font-weight:600; }
  .vz-stingers { display:flex; flex-wrap:wrap; gap:4px; }
  .vz-stingers button { font-size:11px; padding:4px 7px; }
`;

let cssInjected = false;
function ensureEmbedCss() {
  if (cssInjected || typeof document === 'undefined') return;
  const style = document.createElement('style');
  style.textContent = EMBED_CSS;
  document.head.appendChild(style);
  cssInjected = true;
}

export function mountVizardStage(container, options = {}) {
  ensureEmbedCss();
  const root = document.createElement('div');
  root.className = 'vz-embed';
  root.innerHTML = `
    <div class="vz-embed-head">
      <div class="vz-embed-title"><span class="vz-embed-led"></span>FM-1 Visual Screen · agent-vizard</div>
      <a class="vz-embed-link" href="https://ehartye.github.io/agent-vizard/" target="_blank" rel="noopener">Open Full Vizard Studio ↗</a>
    </div>
    <div class="vz-embed-body">
      <div class="vz-bezel"><canvas width="240" height="240"></canvas></div>
      <div class="vz-controls">
        <div class="vz-row">
          <select class="vz-sel-scene" aria-label="Visual scene"></select>
          <select class="vz-sel-pal" aria-label="Color palette"></select>
          <select class="vz-sel-preset" aria-label="World preset"><option value="">Preset…</option></select>
        </div>
        <div class="vz-row">
          <button type="button" class="vz-btn-size">Expand 16:9</button>
          <button type="button" class="vz-btn-trails active">Trails</button>
          <button type="button" class="vz-btn-sym">Sym: Off</button>
        </div>
        <div class="vz-stingers"></div>
      </div>
    </div>
  `;
  container.innerHTML = '';
  container.appendChild(root);

  const bezel = root.querySelector('.vz-bezel');
  const canvas = root.querySelector('canvas');
  const selScene = root.querySelector('.vz-sel-scene');
  const selPal = root.querySelector('.vz-sel-pal');
  const selPreset = root.querySelector('.vz-sel-preset');
  const btnSize = root.querySelector('.vz-btn-size');
  const btnTrails = root.querySelector('.vz-btn-trails');
  const btnSym = root.querySelector('.vz-btn-sym');
  const stingerBox = root.querySelector('.vz-stingers');

  const engine = new VizEngine(canvas);
  engine.dprCap = 1;
  canvas.width = 240;
  canvas.height = 240;
  engine.glCanvas.width = 240;
  engine.glCanvas.height = 240;

  const state = {
    bands: new Uint8Array(16),
    rms: 0,
    beatPulse: 0,
    sceneId: options.initialSceneId ?? 6,
    paletteId: options.initialPaletteId ?? 20,
    params: [38, 38, 42, 42, 100, 128, 216, 128],
    flags: VIZ_FLAG.FX_TRAILS | VIZ_FLAG.BEAT_PUNCH,
    stingers: 0,
    masterGain: 140,
    bpm: 120,
  };

  SCENE_NAMES.forEach((name, id) => {
    const o = document.createElement('option');
    o.value = String(id);
    o.textContent = name;
    selScene.appendChild(o);
  });
  selScene.value = String(state.sceneId);

  BUILTIN_PALETTES.forEach((p, id) => {
    const o = document.createElement('option');
    o.value = String(id);
    o.textContent = p.name;
    selPal.appendChild(o);
  });
  selPal.value = String(state.paletteId);

  PRESETS.forEach((p, idx) => {
    const o = document.createElement('option');
    o.value = String(idx);
    o.textContent = p.name;
    selPreset.appendChild(o);
  });

  [0, 1, 2, 3, 8, 13].forEach((bit) => {
    const def = STINGER_DEFS[bit];
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = def.name;
    const mask = 1 << bit;
    const on = () => { state.stingers |= mask; b.classList.add('active'); };
    const off = () => { state.stingers &= ~mask; b.classList.remove('active'); };
    b.addEventListener('pointerdown', on);
    b.addEventListener('pointerup', off);
    b.addEventListener('pointerleave', off);
    stingerBox.appendChild(b);
  });

  selScene.addEventListener('change', () => { state.sceneId = Number(selScene.value); });
  selPal.addEventListener('change', () => { state.paletteId = Number(selPal.value); });
  selPreset.addEventListener('change', () => {
    if (!selPreset.value) return;
    const p = PRESETS[Number(selPreset.value)];
    state.sceneId = p.sceneId;
    state.paletteId = p.paletteId;
    state.params = [...p.params];
    state.flags = p.flags;
    selScene.value = String(state.sceneId);
    selPal.value = String(state.paletteId);
  });

  let wide = false;
  btnSize.addEventListener('click', () => {
    wide = !wide;
    bezel.classList.toggle('wide', wide);
    const w = wide ? 560 : 240;
    const h = wide ? 316 : 240;
    canvas.width = w;
    canvas.height = h;
    engine.glCanvas.width = w;
    engine.glCanvas.height = h;
    btnSize.textContent = wide ? '240x240 FM-1' : 'Expand 16:9';
  });

  btnTrails.addEventListener('click', () => {
    state.flags ^= VIZ_FLAG.FX_TRAILS;
    btnTrails.classList.toggle('active');
  });

  btnSym.addEventListener('click', () => {
    const cur = (state.flags & VIZ_FLAG.SYM_MASK) >> VIZ_FLAG.SYM_SHIFT;
    const next = (cur + 1) % 3;
    state.flags = (state.flags & ~VIZ_FLAG.SYM_MASK) | (next << VIZ_FLAG.SYM_SHIFT);
    btnSym.textContent = next === 0 ? 'Sym: Off' : next === 1 ? 'Sym: 2-Way' : 'Sym: 4-Way';
  });

  let fftAnalyser = null;
  let waveAnalyser = null;
  let fftFloat = null;
  let waveBuf = null;
  let sampleRate = 48000;
  let prevFlux = 0;

  function setAudioNode(audioCtx, sourceNode) {
    if (!audioCtx || !sourceNode) return;
    sampleRate = audioCtx.sampleRate || 48000;
    fftAnalyser = audioCtx.createAnalyser();
    fftAnalyser.fftSize = 2048;
    fftAnalyser.smoothingTimeConstant = 0.55;
    waveAnalyser = audioCtx.createAnalyser();
    waveAnalyser.fftSize = 512;
    waveAnalyser.smoothingTimeConstant = 0.2;
    sourceNode.connect(fftAnalyser);
    sourceNode.connect(waveAnalyser);
    fftFloat = new Float32Array(fftAnalyser.frequencyBinCount);
    waveBuf = new Float32Array(waveAnalyser.fftSize);
  }

  if (options.audioContext && options.sourceNode) {
    setAudioNode(options.audioContext, options.sourceNode);
  }

  let destroyed = false;
  let rafId = 0;
  const t0 = performance.now();

  function step() {
    if (destroyed) return;
    const tSec = (performance.now() - t0) / 1000;
    if (fftAnalyser && waveAnalyser && fftFloat && waveBuf) {
      fftAnalyser.getFloatFrequencyData(fftFloat);
      waveAnalyser.getFloatTimeDomainData(waveBuf);
      let sumSq = 0;
      for (let i = 0; i < waveBuf.length; i++) sumSq += waveBuf[i] * waveBuf[i];
      state.rms = Math.min(255, Math.round(Math.sqrt(sumSq / waveBuf.length) * 520));
      let flux = 0;
      const binHz = sampleRate / fftAnalyser.fftSize;
      const minHz = 28;
      const ratio = 13500 / minHz;
      for (let b = 0; b < 16; b++) {
        const lo = Math.max(1, Math.floor((minHz * Math.pow(ratio, b / 16)) / binHz));
        const hi = Math.max(lo + 1, Math.min(fftFloat.length, Math.ceil((minHz * Math.pow(ratio, (b + 1) / 16)) / binHz)));
        let sumP = 0;
        for (let k = lo; k < hi; k++) {
          const db = fftFloat[k];
          if (db > -90 && Number.isFinite(db)) sumP += Math.pow(10, db / 10);
        }
        let val = 0;
        if (sumP > 0) {
          const norm = Math.max(0, Math.min(1, (10 * Math.log10(sumP) + (b / 15) * 6 + 72) / 58));
          val = Math.min(255, Math.round(Math.pow(norm, 1.3) * 255));
        }
        if (b < 5 && val > state.bands[b]) flux += val - state.bands[b];
        state.bands[b] = val;
      }
      if (flux > 60 && flux > prevFlux * 1.35) state.beatPulse = Math.min(255, Math.round(flux * 1.4));
      else state.beatPulse = Math.floor(state.beatPulse * 0.82);
      prevFlux = prevFlux * 0.7 + flux * 0.3;
    } else {
      // Gentle idle phosphor breathing when no audio is playing yet
      state.rms = Math.round(28 + 14 * Math.sin(tSec * 1.8));
      for (let b = 0; b < 16; b++) {
        state.bands[b] = Math.round(22 + 18 * Math.max(0, Math.sin(tSec * 2.2 + b * 0.4)));
      }
      state.beatPulse = 0;
    }
    engine.render(state, tSec);
    rafId = requestAnimationFrame(step);
  }
  rafId = requestAnimationFrame(step);

  return {
    setAudioNode,
    setScene(id) { state.sceneId = id; selScene.value = String(id); },
    setPalette(id) { state.paletteId = id; selPal.value = String(id); },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(rafId);
      container.innerHTML = '';
    },
  };
}
