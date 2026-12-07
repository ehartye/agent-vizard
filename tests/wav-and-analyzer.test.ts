// SPDX-License-Identifier: MPL-2.0
import { describe, expect, it } from 'vitest';
import { analyzeMonoAudio } from '../src/audio/analyzer.ts';
import { generateSyntheticStereoAudio } from '../src/audio/synthetic.ts';
import { decodeWavBuffer, encodeStereoPcm16Wav } from '../src/audio/wav.ts';
import { parseVizardProject } from '../src/schema/project.ts';
import { compileProjectTimeline } from '../src/timeline/compile.ts';

describe('WAV codec, 16-band FFT/onset analyzer, and deterministic timeline compiler', () => {
  it('round-trips stereo PCM16 WAV encoding and decoding', () => {
    const syn = generateSyntheticStereoAudio({ pattern: 'four-on-the-floor', bpm: 120, durationSec: 1.0 });
    const wavBytes = encodeStereoPcm16Wav(syn.left, syn.right, syn.sampleRate);
    const decoded = decodeWavBuffer(wavBytes);
    expect(decoded.sampleRate).toBe(48000);
    expect(decoded.channels).toBe(2);
    expect(decoded.numFrames).toBe(48000);
    expect(decoded.durationSec).toBeCloseTo(1.0, 3);
  });

  it('maps 60 Hz sub-bass to low bands and 4 kHz tone to upper bands', () => {
    const sr = 48000;
    const n = sr; // 1 second
    const low = new Float32Array(n);
    const high = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      low[i] = Math.sin((2 * Math.PI * 60 * i) / sr) * 0.7;
      high[i] = Math.sin((2 * Math.PI * 4000 * i) / sr) * 0.7;
    }
    const lowRes = analyzeMonoAudio(low, sr, { fps: 30 });
    const highRes = analyzeMonoAudio(high, sr, { fps: 30 });
    const lowLast = lowRes.frames[lowRes.frames.length - 1].bands;
    const highLast = highRes.frames[highRes.frames.length - 1].bands;

    expect(Math.max(lowLast[0], lowLast[1], lowLast[2])).toBeGreaterThan(150);
    expect(lowLast[12]).toBeLessThan(20);
    expect(Math.max(highLast[11], highLast[12], highLast[13])).toBeGreaterThan(150);
    expect(highLast[1]).toBeLessThan(20);
  });

  it('produces bit-identical telemetrySha256 across repeated timeline compilations', () => {
    const proj = parseVizardProject({
      schema: 'vizard/project@1',
      title: 'Determinism Check',
      audio: { synthetic: { pattern: 'four-on-the-floor', bpm: 120, durationSec: 3 } },
      canvas: { preset: 'fm1', fps: 30, seed: 99 },
      patch: { preset: 'Outrun Cruise' },
      timeline: [
        { bar: 2, beat: 1, palette: 'Ultraviolet', stingers: ['RGB'], stingerDurationBeats: 0.5 },
      ],
    });
    const a = compileProjectTimeline(proj);
    const b = compileProjectTimeline(proj);
    expect(a.frames.length).toBe(90);
    expect(a.telemetrySha256).toBe(b.telemetrySha256);
    expect(a.summary.beatHits).toBeGreaterThan(0);
  });
});
