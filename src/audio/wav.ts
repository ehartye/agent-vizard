// SPDX-License-Identifier: MPL-2.0
// Canonical RIFF/WAVE decoder (PCM 16/24/32-bit & IEEE Float 32-bit) and encoder.

import { readFileSync, writeFileSync } from 'node:fs';
import { VizardError } from '../errors.ts';

export interface DecodedWav {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  audioFormat: number;
  numFrames: number;
  durationSec: number;
  mono: Float32Array;
  left: Float32Array;
  right: Float32Array;
}

export function decodeWavBuffer(buf: Uint8Array): DecodedWav {
  if (buf.byteLength < 44) {
    throw new VizardError('E_WAV_FORMAT', `WAV file too small (${buf.byteLength} bytes)`);
  }
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tag = (off: number) =>
    String.fromCharCode(buf[off], buf[off + 1], buf[off + 2], buf[off + 3]);

  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') {
    throw new VizardError('E_WAV_FORMAT', 'Invalid RIFF/WAVE header');
  }

  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;

  let off = 12;
  while (off + 8 <= buf.byteLength) {
    const id = tag(off);
    const size = dv.getUint32(off + 4, true);
    const payloadStart = off + 8;
    const payloadEnd = Math.min(buf.byteLength, payloadStart + size);

    if (id === 'fmt ') {
      if (size < 16) {
        throw new VizardError('E_WAV_FORMAT', `Invalid fmt chunk size: ${size}`);
      }
      audioFormat = dv.getUint16(payloadStart, true);
      channels = dv.getUint16(payloadStart + 2, true);
      sampleRate = dv.getUint32(payloadStart + 4, true);
      bitsPerSample = dv.getUint16(payloadStart + 14, true);
      // WAVE_FORMAT_EXTENSIBLE (0xFFFE): read SubFormat GUID's first 2 bytes
      if (audioFormat === 0xfffe && size >= 40) {
        audioFormat = dv.getUint16(payloadStart + 24, true);
      }
    } else if (id === 'data') {
      dataOffset = payloadStart;
      dataSize = payloadEnd - payloadStart;
      break;
    }

    off = payloadStart + size + (size & 1);
  }

  if (dataOffset < 0 || channels < 1 || sampleRate < 1) {
    throw new VizardError('E_WAV_FORMAT', 'WAV missing valid fmt or data chunk');
  }

  const bytesPerSample = bitsPerSample >> 3;
  if (
    (audioFormat !== 1 && audioFormat !== 3) ||
    (audioFormat === 1 && bitsPerSample !== 16 && bitsPerSample !== 24 && bitsPerSample !== 32) ||
    (audioFormat === 3 && bitsPerSample !== 32)
  ) {
    throw new VizardError(
      'E_WAV_FORMAT',
      `Unsupported WAV format=${audioFormat} bitsPerSample=${bitsPerSample} (supported: PCM 16/24/32-bit, IEEE Float 32-bit)`,
    );
  }

  const frameStride = channels * bytesPerSample;
  const numFrames = Math.floor(dataSize / frameStride);
  const left = new Float32Array(numFrames);
  const right = new Float32Array(numFrames);
  const mono = new Float32Array(numFrames);

  const readSample = (pos: number): number => {
    if (audioFormat === 3) {
      return dv.getFloat32(pos, true);
    }
    if (bitsPerSample === 16) {
      return dv.getInt16(pos, true) / 32768;
    }
    if (bitsPerSample === 24) {
      const b0 = buf[pos];
      const b1 = buf[pos + 1];
      const b2 = buf[pos + 2];
      const s = (b0 | (b1 << 8) | (b2 << 16)) << 8 >> 8;
      return s / 8388608;
    }
    return dv.getInt32(pos, true) / 2147483648;
  };

  for (let i = 0; i < numFrames; i++) {
    const base = dataOffset + i * frameStride;
    const l = readSample(base);
    const r = channels >= 2 ? readSample(base + bytesPerSample) : l;
    left[i] = l;
    right[i] = r;
    if (channels <= 2) {
      mono[i] = 0.5 * (l + r);
    } else {
      let sum = 0;
      for (let c = 0; c < channels; c++) sum += readSample(base + c * bytesPerSample);
      mono[i] = sum / channels;
    }
  }

  return {
    sampleRate,
    channels,
    bitsPerSample,
    audioFormat,
    numFrames,
    durationSec: numFrames / sampleRate,
    mono,
    left,
    right,
  };
}

export function readWavFile(filePath: string): DecodedWav {
  const bytes = readFileSync(filePath);
  return decodeWavBuffer(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
}

export function encodeStereoPcm16Wav(
  left: Float32Array,
  right: Float32Array,
  sampleRate = 48000,
): Uint8Array {
  const n = Math.min(left.length, right.length);
  const dataBytes = n * 4;
  const out = new Uint8Array(44 + dataBytes);
  const dv = new DataView(out.buffer);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[off + i] = s.charCodeAt(i);
  };
  writeStr(0, 'RIFF');
  dv.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); // PCM
  dv.setUint16(22, 2, true); // stereo
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * 4, true);
  dv.setUint16(32, 4, true);
  dv.setUint16(34, 16, true);
  writeStr(36, 'data');
  dv.setUint32(40, dataBytes, true);

  let pos = 44;
  for (let i = 0; i < n; i++) {
    const cl = Math.max(-1, Math.min(1, left[i]));
    const cr = Math.max(-1, Math.min(1, right[i]));
    dv.setInt16(pos, Math.round(cl * 32767), true);
    dv.setInt16(pos + 2, Math.round(cr * 32767), true);
    pos += 4;
  }
  return out;
}

export function writeStereoPcm16Wav(
  filePath: string,
  left: Float32Array,
  right: Float32Array,
  sampleRate = 48000,
): void {
  writeFileSync(filePath, encodeStereoPcm16Wav(left, right, sampleRate));
}
