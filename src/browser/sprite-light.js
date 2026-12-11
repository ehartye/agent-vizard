// SPDX-License-Identifier: MPL-2.0
// Shared browser module: audio-reactive normal-map lighting for agent-sprites frames.
// Used by the headless renderer's sprite layers and by the showcase site's pixel stage.

/** Lighting modes, by index: matches the showcase stage's Lighting control. */
export const SPRITE_LIGHT_MODES = ['audio-lamp', 'beat-rim', 'warm-lantern', 'natural'];

/**
 * Light one sprite frame with its paired normal map into `scratch` (a canvas), and return it.
 * `colour` and `normal` are ImageData of the full sheets; `rect` is the frame's source rectangle.
 * `mode` is an index into SPRITE_LIGHT_MODES; `glow` is 0..1+; `lightPos` is [x, y, z] in
 * frame-relative units (-1..1); `lightRgb` is [r, g, b] 0..255.
 */
export function lightSpriteFrame(scratch, colour, normal, rect, mode, glow, lightPos, lightRgb) {
  const { x: sx, y: sy, w, h } = rect;
  if (scratch.width !== w || scratch.height !== h) {
    scratch.width = w;
    scratch.height = h;
  }
  const sctx = scratch.getContext('2d');
  const out = sctx.createImageData(w, h);
  const dst = out.data;
  const col = colour.data;
  const nrm = normal.data;
  const sw = colour.width;

  const [lx, ly, lz] = lightPos;
  const lr = lightRgb[0] / 255;
  const lg = lightRgb[1] / 255;
  const lb = lightRgb[2] / 255;
  const amb = mode === 2 ? 0.56 : 0.42;
  const strength = 0.65 + glow * 1.35;

  for (let py = 0; py < h; py++) {
    const rowOff = (sy + py) * sw;
    for (let px = 0; px < w; px++) {
      const srcIdx = (rowOff + sx + px) * 4;
      const a = col[srcIdx + 3];
      const dstIdx = (py * w + px) * 4;
      if (a === 0) {
        dst[dstIdx + 3] = 0;
        continue;
      }
      const nx = nrm[srcIdx] / 127.5 - 1;
      const ny = nrm[srcIdx + 1] / 127.5 - 1;
      const nz = Math.max(0.05, nrm[srcIdx + 2] / 127.5 - 1);

      const vx = lx - (px / w - 0.5) * 2;
      const vy = ly - (py / h - 0.5) * 2;
      const vz = lz;
      const inv = 1 / Math.hypot(vx, vy, vz);
      const ndl = Math.max(0, nx * vx * inv + ny * vy * inv + nz * vz * inv);
      const rim = mode === 1 ? Math.pow(1 - Math.min(1, nz), 2) * glow * 0.9 : 0;
      const k = ndl * strength + rim;

      dst[dstIdx] = Math.min(255, col[srcIdx] * (amb + k * (0.45 + 0.55 * lr)));
      dst[dstIdx + 1] = Math.min(255, col[srcIdx + 1] * (amb + k * (0.45 + 0.55 * lg)));
      dst[dstIdx + 2] = Math.min(255, col[srcIdx + 2] * (amb + k * (0.45 + 0.55 * lb)));
      dst[dstIdx + 3] = a;
    }
  }
  sctx.putImageData(out, 0, 0);
  return scratch;
}
