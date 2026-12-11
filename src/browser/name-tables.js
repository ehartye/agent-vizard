// SPDX-License-Identifier: MPL-2.0
// Name tables and encoders shared by the CLI catalog (src/catalog/scenes.ts) and the browser VizardSource,
// so a scene, layer option, palette or stinger name means the same thing in a .vizard.json and in a web page.

export function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function discreteBucketByte(choiceIdx, count) {
  const clamped = Math.max(0, Math.min(count - 1, Math.floor(choiceIdx)));
  return Math.min(255, Math.floor(((clamped + 0.5) * 256) / count));
}

export function encodeZoomValue(val) {
  // Accept 0..1 normalized, 0.5..2.0 multiplier, or 50..200 percentage
  if (val > 2.0 && val <= 200) {
    const norm = (val - 50) / 150;
    return Math.max(0, Math.min(255, Math.round(norm * 255)));
  }
  if (val > 1.0 && val <= 2.0) {
    const norm = (val - 0.5) / 1.5;
    return Math.max(0, Math.min(255, Math.round(norm * 255)));
  }
  return Math.max(0, Math.min(255, Math.round(Math.max(0, Math.min(1, val)) * 255)));
}

export const SCENE_ALIASES = Object.freeze({
  hat: 0,
  logo: 0,
  'vizard-hat': 0,
  eyesy: 1,
  orbit: 1,
  scope: 2,
  tek: 2,
  lissajous: 2,
  oscilloscope: 2,
  atari: 3,
  c240: 3,
  lzx: 4,
  rasterizer: 4,
  dx7: 5,
  wireframe: 5,
  horizon: 6,
  zenith: 7,
  talking: 8,
  'talking-head': 8,
  broadcast: 8,
  glsl: 9,
  shader: 9,
  custom: 9,
});

export const STINGER_ALIASES = Object.freeze({
  invert: 0,
  flash: 1,
  'phosphor-flash': 1,
  zoom: 2,
  'zoom-burst': 2,
  glitch: 3,
  'scanline-glitch': 3,
  spin: 4,
  'camera-spin': 4,
  strobe: 5,
  'strobe-black': 5,
  solar: 6,
  solarize: 6,
  mosaic: 7,
  pixelate: 7,
  rgb: 8,
  'rgb-split': 8,
  'mir-x': 9,
  'mirror-x': 9,
  'mir-y': 10,
  'mirror-y': 10,
  smear: 11,
  'trail-max': 11,
  noise: 12,
  'white-noise': 12,
  hue: 13,
  'hue-rotate': 13,
  drop: 14,
  'beat-drop': 14,
});

export const PARAM_KEY_ALIASES = Object.freeze({
  adscreen: ['ad-screen', 'ad'],
  atmosphere: ['atmo'],
  background: ['bg'],
  troposphere: ['tropo'],
  viz: ['visualizer'],
});
