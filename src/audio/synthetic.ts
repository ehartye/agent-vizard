// SPDX-License-Identifier: MPL-2.0
// Deterministic 48 kHz stereo synthetic groove generator for WAV-free visual testing & previews.

export type SyntheticPattern = 'four-on-the-floor' | 'breakbeat' | 'ambient' | 'silence';

export interface SyntheticAudioOptions {
  pattern: SyntheticPattern;
  bpm?: number;
  durationSec: number;
  sampleRate?: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateSyntheticStereoAudio(opts: SyntheticAudioOptions): {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
} {
  const sampleRate = opts.sampleRate ?? 48000;
  const bpm = opts.bpm ?? 120;
  const totalSamples = Math.max(1, Math.round(opts.durationSec * sampleRate));
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  if (opts.pattern === 'silence') {
    return { left, right, sampleRate };
  }

  const rand = mulberry32(0x56495a31);
  const stepSec = 60 / bpm / 4; // 16th note
  const totalSteps = Math.ceil(opts.durationSec / stepSec);

  const addKick = (startSample: number, amp: number) => {
    const dur = Math.min(Math.floor(sampleRate * 0.22), totalSamples - startSample);
    let phase = 0;
    for (let i = 0; i < dur; i++) {
      const t = i / sampleRate;
      const freq = 42 + 125 * Math.exp(-t * 26);
      phase += (2 * Math.PI * freq) / sampleRate;
      const env = Math.exp(-t * 14);
      const s = Math.sin(phase) * env * amp;
      left[startSample + i] += s;
      right[startSample + i] += s;
    }
  };

  const addSnare = (startSample: number, amp: number) => {
    const dur = Math.min(Math.floor(sampleRate * 0.14), totalSamples - startSample);
    let phase = 0;
    let lp = 0;
    for (let i = 0; i < dur; i++) {
      const t = i / sampleRate;
      phase += (2 * Math.PI * (190 - 50 * t)) / sampleRate;
      const noise = rand() * 2 - 1;
      lp += 0.35 * (noise - lp);
      const hp = noise - lp;
      const env = Math.exp(-t * 24);
      const s = (Math.sin(phase) * 0.45 + hp * 0.75) * env * amp;
      left[startSample + i] += s * 0.96;
      right[startSample + i] += s * 1.04;
    }
  };

  const addHat = (startSample: number, amp: number, open: boolean) => {
    const dur = Math.min(Math.floor(sampleRate * (open ? 0.12 : 0.04)), totalSamples - startSample);
    let prev = 0;
    for (let i = 0; i < dur; i++) {
      const t = i / sampleRate;
      const n = rand() * 2 - 1;
      const hp = n - prev;
      prev = n;
      const env = Math.exp(-t * (open ? 22 : 70));
      const s = hp * env * amp;
      left[startSample + i] += s * 1.05;
      right[startSample + i] += s * 0.95;
    }
  };

  const addFmNote = (startSample: number, freq: number, durSec: number, amp: number, pan: number) => {
    const dur = Math.min(Math.floor(sampleRate * durSec), totalSamples - startSample);
    let carPhase = 0;
    let modPhase = 0;
    const lg = Math.cos(((pan + 1) * Math.PI) / 4);
    const rg = Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = 0; i < dur; i++) {
      const t = i / sampleRate;
      const env = Math.min(1, t / 0.008) * Math.exp(-t / Math.max(0.05, durSec * 0.45));
      const modIdx = 2.6 * Math.exp(-t * 6);
      modPhase += (2 * Math.PI * freq * 2) / sampleRate;
      carPhase += (2 * Math.PI * freq) / sampleRate;
      const s = Math.sin(carPhase + modIdx * Math.sin(modPhase)) * env * amp;
      left[startSample + i] += s * lg;
      right[startSample + i] += s * rg;
    }
  };

  const m2f = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);
  const bassNotes = [33, 33, 45, 33, 40, 36, 43, 31];
  const arpNotes = [57, 60, 64, 67, 69, 67, 64, 60];

  for (let step = 0; step < totalSteps; step++) {
    const startSample = Math.floor(step * stepSec * sampleRate);
    if (startSample >= totalSamples) break;
    const s = step % 16;

    if (opts.pattern === 'four-on-the-floor') {
      if (s % 4 === 0) addKick(startSample, 0.72);
      if (s === 4 || s === 12) addSnare(startSample, 0.36);
      if (s % 2 === 1) addHat(startSample, 0.16, s === 14);
      if (s % 2 === 0) addFmNote(startSample, m2f(bassNotes[(step >> 1) % bassNotes.length]), stepSec * 1.8, 0.28, -0.15);
      addFmNote(startSample, m2f(arpNotes[step % arpNotes.length] + ((step >> 4) % 2) * 12), stepSec * 1.6, 0.16, s % 2 === 0 ? -0.45 : 0.45);
    } else if (opts.pattern === 'breakbeat') {
      if (s === 0 || s === 6 || s === 10) addKick(startSample, 0.72);
      if (s === 4 || s === 12 || s === 15) addSnare(startSample, 0.38);
      addHat(startSample, s % 2 === 0 ? 0.12 : 0.18, s === 14);
      if (s === 0 || s === 6 || s === 10) addFmNote(startSample, m2f(bassNotes[step % bassNotes.length]), stepSec * 2.5, 0.3, 0);
    } else if (opts.pattern === 'ambient') {
      if (s === 0) {
        const root = 48 + ((step >> 4) % 4) * 2;
        addFmNote(startSample, m2f(root), stepSec * 16, 0.24, -0.4);
        addFmNote(startSample, m2f(root + 7), stepSec * 16, 0.2, 0.4);
        addFmNote(startSample, m2f(root + 12), stepSec * 14, 0.14, 0);
      }
      if (s % 4 === 2) {
        addFmNote(startSample, m2f(arpNotes[step % arpNotes.length] + 12), stepSec * 5, 0.1, (s - 8) / 10);
      }
    }
  }

  // Soft-clip master to -1.0 dBFS
  for (let i = 0; i < totalSamples; i++) {
    left[i] = Math.tanh(left[i]) * 0.89;
    right[i] = Math.tanh(right[i]) * 0.89;
  }

  return { left, right, sampleRate };
}
