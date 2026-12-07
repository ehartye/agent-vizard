// SPDX-License-Identifier: MPL-2.0
// Plain-HTTP LAN preview server with Range 206 audio streaming, live VizEngine stage, Mediabunny MP4, & WebMIDI SysEx.

import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CURATED_PRESETS,
  DEFAULT_CUSTOM_GLSL,
  PALETTES,
  SCENES,
  STINGERS,
} from '../catalog/scenes.ts';
import { VizardError } from '../errors.ts';
import type { VizardProject } from '../schema/project.ts';

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const VENDOR_BBS_ROOT = join(PACKAGE_ROOT, 'vendor', 'vizardfm', 'bbs', 'src');

export interface PreviewServerOptions {
  project?: VizardProject;
  projectPath?: string;
  wavPath?: string;
  host?: string;
  port?: number;
}

export interface PreviewServerHandle {
  port: number;
  host: string;
  localUrl: string;
  lanUrl: string | null;
  close: () => Promise<void>;
}

function getLanIpv4(): string | null {
  const ifaces = networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) {
        return entry.address;
      }
    }
  }
  return null;
}

function streamRangeFile(req: IncomingMessage, res: ServerResponse, filePath: string, contentType: string): void {
  const stat = statSync(filePath);
  const total = stat.size;
  const range = req.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!match) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      res.end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
    if (start > end || start >= total) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': String(end - start + 1),
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
    });
    createReadStream(filePath, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, {
    'Content-Length': String(total),
    'Accept-Ranges': 'bytes',
    'Content-Type': contentType,
    'Cache-Control': 'no-cache',
  });
  createReadStream(filePath).pipe(res);
}

function buildPreviewHtml(title: string, hasAudio: boolean): string {
  const safeTitle = title.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] ?? c));
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${safeTitle} — agent-vizard LAN Preview</title>
<style>
  :root {
    --chassis: #171b21; --bezel: #242a33; --well: #090c10;
    --cyan: #52f2c8; --amber: #ff9f38; --rec: #ff4258;
    --ink: #e8eef5; --muted: #93a1b5; --rule: #343d4b;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--chassis); color: var(--ink); font-family: system-ui, -apple-system, sans-serif; }
  header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 18px; background: var(--bezel); border-bottom: 1px solid var(--rule); }
  h1 { margin: 0; font-size: 16px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--cyan); }
  .bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  button, select { background: #1c222b; color: var(--ink); border: 1px solid var(--rule); border-radius: 6px; padding: 6px 10px; font-size: 13px; cursor: pointer; }
  button:hover, select:hover { border-color: var(--cyan); }
  button.active { background: var(--cyan); color: #091014; border-color: var(--cyan); font-weight: 600; }
  button.rec { border-color: var(--rec); color: var(--rec); }
  button.rec.active { background: var(--rec); color: #fff; }
  main { display: grid; grid-template-columns: minmax(280px, 1fr) 320px; gap: 16px; padding: 16px; max-width: 1360px; margin: 0 auto; }
  @media (max-width: 860px) { main { grid-template-columns: 1fr; } }
  .stage-wrap { background: var(--bezel); border: 1px solid var(--rule); border-radius: 12px; padding: 14px; display: flex; flex-direction: column; align-items: center; gap: 12px; }
  .canvas-box { background: var(--well); border: 2px solid #303947; border-radius: 10px; overflow: hidden; display: flex; align-items: center; justify-content: center; width: 100%; aspect-ratio: 16/9; }
  .canvas-box.fm1 { width: 264px; height: 264px; aspect-ratio: 1/1; padding: 12px; border-radius: 16px; box-shadow: inset 0 0 18px rgba(0,0,0,0.85); }
  #viz-canvas { width: 100%; height: 100%; display: block; image-rendering: pixelated; }
  .panel { background: var(--bezel); border: 1px solid var(--rule); border-radius: 12px; padding: 14px; display: flex; flex-direction: column; gap: 12px; }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  label { display: flex; flex-direction: column; gap: 4px; font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; }
  .stingers { display: grid; grid-template-columns: repeat(5, 1fr); gap: 5px; }
  .stingers button { padding: 6px 4px; font-size: 11px; }
  audio { width: 100%; }
  .status { font-family: ui-monospace, monospace; font-size: 11px; color: var(--muted); }
</style>
</head>
<body>
<header>
  <h1>AGENT-VIZARD // ${safeTitle}</h1>
  <div class="bar">
    <button id="btn-mode-fm1">240x240 FM-1</button>
    <button id="btn-mode-hd" class="active">HD Stage</button>
    <button id="btn-groove">FM Groove</button>
    <button id="btn-rec" class="rec">Record MP4</button>
    <button id="btn-midi">WebMIDI FM-1</button>
  </div>
</header>
<main>
  <section class="stage-wrap">
    <div id="canvas-box" class="canvas-box">
      <canvas id="viz-canvas" width="960" height="540"></canvas>
    </div>
    ${hasAudio ? '<audio id="track-audio" controls crossorigin="anonymous" src="/audio"></audio>' : '<div class="status">No WAV attached — click FM Groove to test audio-reactive scenes live.</div>'}
    <div id="status-line" class="status">Ready</div>
  </section>
  <aside class="panel">
    <div class="grid2">
      <label>Scene <select id="sel-scene"></select></label>
      <label>Palette <select id="sel-palette"></select></label>
    </div>
    <label>Preset <select id="sel-preset"><option value="">-- Custom --</option></select></label>
    <div class="bar">
      <button id="btn-trails" class="active">Trails</button>
      <button id="btn-beat" class="active">Beat Punch</button>
      <button id="btn-lfo">LFO Drift</button>
      <button id="btn-sym">Sym: Off</button>
    </div>
    <div id="knob-grid" class="grid2"></div>
    <div>
      <div class="status" style="margin-bottom:6px;">VJ STINGERS (Hold)</div>
      <div id="stinger-grid" class="stingers"></div>
    </div>
  </aside>
</main>
<script type="module">
import { VizEngine } from '/vendor/renderer.js';
import { AudioHub } from '/vendor/io.js';
import { VIZ_FLAG, packTelemetry, sysexEncode } from '/vendor/protocol.js';
import { Output, Mp4OutputFormat, CanvasSource, BufferTarget } from '/vendor/mediabunny.js';

const meta = await (await fetch('/api/meta')).json();
const canvas = document.getElementById('viz-canvas');
const box = document.getElementById('canvas-box');
const statusEl = document.getElementById('status-line');
const engine = new VizEngine(canvas);
engine.dprCap = 1;
const audio = new AudioHub();

const state = {
  bands: new Uint8Array(16),
  rms: 0, beatPulse: 0,
  sceneId: meta.initialSceneId ?? 6,
  paletteId: meta.initialPaletteId ?? 20,
  params: meta.initialParams ? [...meta.initialParams] : [128,128,96,160,128,128,64,128],
  flags: meta.initialFlags ?? (VIZ_FLAG.FX_TRAILS | VIZ_FLAG.BEAT_PUNCH),
  stingers: 0, masterGain: 128, bpm: 120,
};

let fm1Mode = false;
function applySize() {
  if (fm1Mode) {
    box.classList.add('fm1');
    canvas.width = 240; canvas.height = 240;
    engine.glCanvas.width = 240; engine.glCanvas.height = 240;
  } else {
    box.classList.remove('fm1');
    canvas.width = 960; canvas.height = 540;
    engine.glCanvas.width = 960; engine.glCanvas.height = 540;
  }
}
applySize();

const selScene = document.getElementById('sel-scene');
meta.scenes.forEach((s) => {
  const o = document.createElement('option');
  o.value = String(s.id); o.textContent = s.id + ': ' + s.name;
  selScene.appendChild(o);
});
selScene.value = String(state.sceneId);

const selPalette = document.getElementById('sel-palette');
meta.palettes.forEach((p) => {
  const o = document.createElement('option');
  o.value = String(p.id); o.textContent = p.name;
  selPalette.appendChild(o);
});
selPalette.value = String(state.paletteId);

const selPreset = document.getElementById('sel-preset');
meta.presets.forEach((p, idx) => {
  const o = document.createElement('option');
  o.value = String(idx); o.textContent = p.name;
  selPreset.appendChild(o);
});

function renderKnobs() {
  const grid = document.getElementById('knob-grid');
  grid.innerHTML = '';
  const sc = meta.scenes[state.sceneId];
  sc.paramLabels.forEach((lbl, idx) => {
    const wrap = document.createElement('label');
    wrap.textContent = lbl;
    const opts = sc.discreteOptions[idx];
    if (opts) {
      const sel = document.createElement('select');
      opts.forEach((name, oi) => {
        const o = document.createElement('option');
        o.value = String(Math.min(255, Math.floor(((oi + 0.5) * 256) / opts.length)));
        o.textContent = name;
        sel.appendChild(o);
      });
      const curIdx = Math.min(opts.length - 1, (state.params[idx] * opts.length) >> 8);
      sel.selectedIndex = curIdx;
      sel.onchange = () => { state.params[idx] = Number(sel.value); };
      wrap.appendChild(sel);
    } else {
      const inp = document.createElement('input');
      inp.type = 'range'; inp.min = '0'; inp.max = '255'; inp.value = String(state.params[idx]);
      inp.oninput = () => { state.params[idx] = Number(inp.value); };
      wrap.appendChild(inp);
    }
    grid.appendChild(wrap);
  });
}
renderKnobs();

selScene.onchange = () => { state.sceneId = Number(selScene.value); renderKnobs(); };
selPalette.onchange = () => { state.paletteId = Number(selPalette.value); };
selPreset.onchange = () => {
  if (!selPreset.value) return;
  const p = meta.presets[Number(selPreset.value)];
  state.sceneId = p.sceneId; state.paletteId = p.paletteId;
  state.params = [...p.params]; state.flags = p.flags;
  selScene.value = String(state.sceneId); selPalette.value = String(state.paletteId);
  renderKnobs();
};

const stGrid = document.getElementById('stinger-grid');
meta.stingers.forEach((st) => {
  const b = document.createElement('button');
  b.textContent = st.name;
  const on = () => { state.stingers |= st.mask; b.classList.add('active'); };
  const off = () => { state.stingers &= ~st.mask; b.classList.remove('active'); };
  b.onpointerdown = on; b.onpointerup = off; b.onpointerleave = off;
  stGrid.appendChild(b);
});

document.getElementById('btn-mode-fm1').onclick = () => { fm1Mode = true; applySize(); document.getElementById('btn-mode-fm1').classList.add('active'); document.getElementById('btn-mode-hd').classList.remove('active'); };
document.getElementById('btn-mode-hd').onclick = () => { fm1Mode = false; applySize(); document.getElementById('btn-mode-hd').classList.add('active'); document.getElementById('btn-mode-fm1').classList.remove('active'); };
document.getElementById('btn-trails').onclick = (e) => { state.flags ^= VIZ_FLAG.FX_TRAILS; e.target.classList.toggle('active'); };
document.getElementById('btn-beat').onclick = (e) => { state.flags ^= VIZ_FLAG.BEAT_PUNCH; e.target.classList.toggle('active'); };
document.getElementById('btn-lfo').onclick = (e) => { state.flags ^= VIZ_FLAG.LFO_DRIFT; e.target.classList.toggle('active'); };
document.getElementById('btn-sym').onclick = (e) => {
  const cur = ((state.flags & VIZ_FLAG.SYM_MASK) >> VIZ_FLAG.SYM_SHIFT);
  const next = (cur + 1) % 3;
  state.flags = (state.flags & ~VIZ_FLAG.SYM_MASK) | (next << VIZ_FLAG.SYM_SHIFT);
  e.target.textContent = 'Sym: ' + (next === 0 ? 'Off' : next === 1 ? '2-Way' : '4-Way');
};

let grooveOn = false;
document.getElementById('btn-groove').onclick = (e) => {
  if (!grooveOn) { audio.startTestSynth(); grooveOn = true; e.target.classList.add('active'); statusEl.textContent = 'Playing built-in FM Groove'; }
  else { audio.stopSource(); grooveOn = false; e.target.classList.remove('active'); statusEl.textContent = 'Stopped'; }
};

const audioEl = document.getElementById('track-audio');
let audioWired = false;
if (audioEl) {
  audioEl.addEventListener('play', () => {
    if (!audioWired) {
      audio.ensureContext();
      const src = audio.ctx.createMediaElementSource(audioEl);
      audio.connectNode(src, true);
      audioWired = true;
    } else if (audio.ctx && audio.ctx.state === 'suspended') {
      audio.ctx.resume();
    }
  });
}

let midiOut = null;
let midiSeq = 0;
document.getElementById('btn-midi').onclick = async () => {
  if (!navigator.requestMIDIAccess) { statusEl.textContent = 'WebMIDI unavailable in this browser'; return; }
  try {
    const access = await navigator.requestMIDIAccess({ sysex: true });
    for (const out of access.outputs.values()) { midiOut = out; break; }
    statusEl.textContent = midiOut ? ('Connected MIDI: ' + midiOut.name) : 'No MIDI outputs found';
  } catch (err) {
    statusEl.textContent = 'WebMIDI denied: ' + err.message;
  }
};

let recOut = null, recVid = null, recFrame = 0;
const btnRec = document.getElementById('btn-rec');
btnRec.onclick = async () => {
  if (!recOut) {
    try {
      recOut = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
      recVid = new CanvasSource(canvas, { codec: 'avc', bitrate: 8_000_000, fps: 60 });
      recOut.addVideoTrack(recVid);
      await recOut.start();
      recFrame = 0;
      btnRec.classList.add('active'); btnRec.textContent = 'Stop MP4';
      statusEl.textContent = 'Recording MP4...';
    } catch (err) {
      recOut = null; recVid = null;
      statusEl.textContent = 'MP4 recording unavailable: ' + err.message;
    }
  } else {
    const out = recOut; recOut = null; recVid = null;
    btnRec.classList.remove('active'); btnRec.textContent = 'Record MP4';
    await out.finalize();
    const blob = new Blob([out.target.buffer], { type: 'video/mp4' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'agent-vizard-capture.mp4'; a.click();
    statusEl.textContent = 'Downloaded MP4 (' + Math.round(blob.size / 1024) + ' KB)';
  }
};

const tStart = performance.now();
function tick() {
  const now = performance.now();
  audio.analyze(now);
  state.bands.set(audio.bands);
  state.rms = audio.rms;
  state.beatPulse = audio.beatPulse;
  engine.render(state, (now - tStart) / 1000);
  if (recVid) recVid.add(recFrame++ / 60, 1 / 60);
  if (midiOut && (midiSeq % 2 === 0)) {
    const pkt = packTelemetry(midiSeq, state, recOut ? 2 : 0, audio.rmsDb, state.bpm, 0x07);
    midiOut.send(sysexEncode(pkt));
  }
  midiSeq++;
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
</script>
</body>
</html>`;
}

export async function startPreviewServer(opts: PreviewServerOptions = {}): Promise<PreviewServerHandle> {
  const host = opts.host ?? '0.0.0.0';
  const port = opts.port ?? 0;

  let wavPath = opts.wavPath ? resolve(opts.wavPath) : undefined;
  if (!wavPath && opts.project && 'wav' in opts.project.audio && opts.projectPath) {
    const candidate = resolve(dirname(opts.projectPath), opts.project.audio.wav);
    if (existsSync(candidate)) wavPath = candidate;
  }
  if (wavPath && !existsSync(wavPath)) {
    throw new VizardError('E_NOT_FOUND', `Preview audio file not found: ${wavPath}`);
  }

  const title = opts.project?.title ?? (wavPath ? wavPath.split(/[\\/]/).pop() ?? 'Vizard Preview' : 'Vizard Live Stage');
  const html = buildPreviewHtml(title, Boolean(wavPath));

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
        res.end(html);
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/meta') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            title,
            scenes: SCENES,
            palettes: PALETTES,
            stingers: STINGERS,
            presets: CURATED_PRESETS,
            defaultGlsl: DEFAULT_CUSTOM_GLSL,
          }),
        );
        return;
      }
      if (req.method === 'GET' && url.pathname === '/audio' && wavPath) {
        const ext = extname(wavPath).toLowerCase();
        const mime = ext === '.mp3' ? 'audio/mpeg' : ext === '.ogg' ? 'audio/ogg' : 'audio/wav';
        streamRangeFile(req, res, wavPath, mime);
        return;
      }
      if (req.method === 'GET' && url.pathname.startsWith('/vendor/')) {
        const rel = url.pathname.slice('/vendor/'.length);
        if (rel.includes('..') || rel.includes('\\')) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        const full = resolve(VENDOR_BBS_ROOT, rel);
        if (!full.startsWith(VENDOR_BBS_ROOT + sep) || !statSync(full, { throwIfNoEntry: false })?.isFile()) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(readFileSync(full, 'utf8'));
        return;
      }
      res.writeHead(404);
      res.end('Not found');
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      res.end(err instanceof Error ? err.message : String(err));
    }
  });

  await new Promise<void>((resolveListen) => server.listen(port, host, resolveListen));
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const lanIp = getLanIpv4();

  return {
    port: actualPort,
    host,
    localUrl: `http://127.0.0.1:${actualPort}`,
    lanUrl: lanIp ? `http://${lanIp}:${actualPort}` : null,
    close: () => new Promise<void>((resolveClose) => server.close(() => resolveClose())),
  };
}
