// SPDX-License-Identifier: MPL-2.0
// Pure-Node deterministic mirror of VizardFM's AudioHub.analyze() (2048-pt FFT, 16 log bands, onset, AutoBpmTracker).

import { AutoBpmTracker } from '../../vendor/vizardfm/bbs/src/io.js';

export interface AudioTelemetryFrame {
  frameIndex: number;
  timeSec: number;
  bands: number[]; // 16 integers 0..255
  rms: number;     // 0..255
  rmsDb: number;   // -96..0
  beatPulse: number; // 0..255
}

export interface AudioAnalysisSummary {
  sampleRate: number;
  durationSec: number;
  fps: number;
  frameCount: number;
  detectedBpm: number;
  bpmConfidence: number;
  bpmLocked: boolean;
  peakRmsDb: number;
  meanRmsDb: number;
  beatHits: number;
  meanBands: number[];
}

export interface AnalyzeOptions {
  fps?: number;
  fftSmoothing?: number;
  syncDelayMs?: number;
  offsetSec?: number;
  durationSec?: number;
}

const FFT_SIZE = 2048;
const HALF_FFT = FFT_SIZE >> 1;
const WAVE_SIZE = 512;

// Precomputed Web Audio Blackman window (alpha = 0.16)
const BLACKMAN_WINDOW = new Float64Array(FFT_SIZE);
for (let n = 0; n < FFT_SIZE; n++) {
  const a = (2 * Math.PI * n) / (FFT_SIZE - 1);
  BLACKMAN_WINDOW[n] = 0.42 - 0.5 * Math.cos(a) + 0.08 * Math.cos(2 * a);
}

// Precomputed bit-reversal table and twiddle factors for 2048-point radix-2 FFT
const BIT_REV = new Uint16Array(FFT_SIZE);
for (let i = 0; i < FFT_SIZE; i++) {
  let x = i;
  let r = 0;
  for (let b = 0; b < 11; b++) {
    r = (r << 1) | (x & 1);
    x >>= 1;
  }
  BIT_REV[i] = r;
}

function fft2048(re: Float64Array, im: Float64Array): void {
  for (let i = 0; i < FFT_SIZE; i++) {
    const j = BIT_REV[i];
    if (j > i) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= FFT_SIZE; len <<= 1) {
    const half = len >> 1;
    const ang = (-2 * Math.PI) / len;
    const wStepRe = Math.cos(ang);
    const wStepIm = Math.sin(ang);
    for (let i = 0; i < FFT_SIZE; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextWRe;
      }
    }
  }
}

export function analyzeMonoAudio(
  mono: Float32Array,
  sampleRate: number,
  opts: AnalyzeOptions = {},
): { frames: AudioTelemetryFrame[]; summary: AudioAnalysisSummary } {
  const fps = opts.fps ?? 60;
  const smoothing = Math.max(0, Math.min(0.95, opts.fftSmoothing ?? 0.55));
  const syncDelaySec = Math.max(0, Math.min(0.25, (opts.syncDelayMs ?? 0) / 1000));
  const offsetSec = Math.max(0, opts.offsetSec ?? 0);
  const totalAudioSec = mono.length / sampleRate;
  const availSec = Math.max(0, totalAudioSec - offsetSec);
  const durationSec =
    opts.durationSec !== undefined ? Math.max(1 / fps, Math.min(opts.durationSec, Math.max(availSec, opts.durationSec))) : Math.max(1 / fps, availSec);
  const frameCount = Math.max(1, Math.round(durationSec * fps));

  const re = new Float64Array(FFT_SIZE);
  const im = new Float64Array(FFT_SIZE);
  const prevMag = new Float64Array(HALF_FFT);
  const fftDb = new Float32Array(HALF_FFT);

  const prevBands = new Uint8Array(16);
  let prevFlux = 0;
  let beatPulse = 0;
  const bpmTracker = new AutoBpmTracker();

  const binHz = sampleRate / FFT_SIZE;
  const minHz = 28;
  const ratio = 13500 / minHz;

  const frames: AudioTelemetryFrame[] = new Array(frameCount);
  const bandSums = new Float64Array(16);
  let peakRmsDb = -96;
  let sumRmsDb = 0;
  let beatHits = 0;

  for (let f = 0; f < frameCount; f++) {
    const timeSec = f / fps;
    const sampleCenter = Math.floor((offsetSec + timeSec - syncDelaySec) * sampleRate);

    // 512-sample RMS window ending at sampleCenter
    let sumSq = 0;
    const waveStart = sampleCenter - WAVE_SIZE;
    for (let i = 0; i < WAVE_SIZE; i++) {
      const idx = waveStart + i;
      const s = idx >= 0 && idx < mono.length ? mono[idx] : 0;
      sumSq += s * s;
    }
    const rmsF = Math.sqrt(sumSq / WAVE_SIZE);
    const rmsDb = rmsF > 1e-5 ? Math.max(-96, 20 * Math.log10(rmsF)) : -96;
    const rms = Math.min(255, Math.round(rmsF * 520));
    if (rmsDb > peakRmsDb) peakRmsDb = rmsDb;
    sumRmsDb += rmsDb;

    // 2048-sample Blackman-windowed FFT ending at sampleCenter
    const fftStart = sampleCenter - FFT_SIZE;
    for (let i = 0; i < FFT_SIZE; i++) {
      const idx = fftStart + i;
      const s = idx >= 0 && idx < mono.length ? mono[idx] : 0;
      re[i] = s * BLACKMAN_WINDOW[i];
      im[i] = 0;
    }
    fft2048(re, im);

    for (let k = 0; k < HALF_FFT; k++) {
      const mag = Math.hypot(re[k], im[k]) / FFT_SIZE;
      const sm = smoothing * prevMag[k] + (1 - smoothing) * mag;
      prevMag[k] = sm;
      fftDb[k] = sm > 1e-12 ? 20 * Math.log10(sm) : -240;
    }

    // 16 logarithmic musical bands matching vendor/vizardfm/bbs/src/io.js
    const bands = new Array<number>(16);
    let flux = 0;
    for (let b = 0; b < 16; b++) {
      const loHz = minHz * Math.pow(ratio, b / 16);
      const hiHz = minHz * Math.pow(ratio, (b + 1) / 16);
      const lo = Math.max(1, Math.floor(loHz / binHz));
      const hi = Math.max(lo + 1, Math.min(HALF_FFT, Math.ceil(hiHz / binHz)));
      let sumPower = 0;
      for (let k = lo; k < hi; k++) {
        const db = fftDb[k];
        if (db > -90 && Number.isFinite(db)) {
          sumPower += Math.pow(10, db / 10);
        }
      }
      let val = 0;
      if (sumPower > 0) {
        const bandDb = 10 * Math.log10(sumPower) + (b / 15) * 6;
        const norm = Math.max(0, Math.min(1, (bandDb + 72) / 58));
        val = Math.min(255, Math.round(Math.pow(norm, 1.3) * 255));
      }
      if (b < 5 && val > prevBands[b]) flux += val - prevBands[b];
      prevBands[b] = val;
      bands[b] = val;
      bandSums[b] += val;
    }

    if (flux > 60 && flux > prevFlux * 1.35) {
      beatPulse = Math.min(255, Math.round(flux * 1.4));
      beatHits++;
    } else {
      beatPulse = Math.floor(beatPulse * 0.82);
    }
    prevFlux = prevFlux * 0.7 + flux * 0.3;

    bpmTracker.push(flux, timeSec * 1000);

    frames[f] = {
      frameIndex: f,
      timeSec,
      bands,
      rms,
      rmsDb: Math.round(rmsDb * 100) / 100,
      beatPulse,
    };
  }

  return {
    frames,
    summary: {
      sampleRate,
      durationSec: Math.round(durationSec * 1000) / 1000,
      fps,
      frameCount,
      detectedBpm: bpmTracker.bpm ?? 120,
      bpmConfidence: Math.round((bpmTracker.confidence ?? 0) * 1000) / 1000,
      bpmLocked: Boolean(bpmTracker.locked),
      peakRmsDb: Math.round(peakRmsDb * 100) / 100,
      meanRmsDb: Math.round((sumRmsDb / frameCount) * 100) / 100,
      beatHits,
      meanBands: Array.from(bandSums, (s) => Math.round((s / frameCount) * 10) / 10),
    },
  };
}
