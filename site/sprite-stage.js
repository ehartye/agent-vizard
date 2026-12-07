// SPDX-License-Identifier: MPL-2.0
// Audio-reactive Agent Sprites Pixel Stage (Scene 10) for the agent-vizard showcase.
// Renders real MIT Aseprite atlases & paired normal maps from ehartye/agent-sprites.

export const SPRITE_STAGE_PARAM_LABELS = [
  'World',
  'Character',
  'Visualizer',
  'Lighting',
  'Tempo',
  'Lamp Glow',
  'Viz Mix',
  'Zoom',
];

export const SPRITE_WORLD_NAMES = [
  'The Last Train',
  'Dusk Shrine',
  'Marmalade Morning',
  'Phosphor Stage',
];
export const SPRITE_CHAR_NAMES = [
  'Tessel Hero',
  'Marmalade Cat',
  'Tessel Duo',
  'World Only',
];
export const SPRITE_VIZ_NAMES = [
  'EQ Skyline',
  'Firefly Orbits',
  'Phosphor Scope',
  'Beat Halo',
  'None',
];
export const SPRITE_LIGHT_NAMES = [
  'Audio Normal Lamp',
  'Beat Rim Strobe',
  'Warm Lantern',
  'Natural Pixels',
];

export const SPRITE_STAGE_DISCRETE = {
  0: SPRITE_WORLD_NAMES,
  1: SPRITE_CHAR_NAMES,
  2: SPRITE_VIZ_NAMES,
  3: SPRITE_LIGHT_NAMES,
};

export function formatSpriteStageParam(idx, rawVal) {
  const lists = [SPRITE_WORLD_NAMES, SPRITE_CHAR_NAMES, SPRITE_VIZ_NAMES, SPRITE_LIGHT_NAMES];
  if (idx < 4) return lists[idx][Math.min(lists[idx].length - 1, (rawVal * lists[idx].length) >> 8)];
  if (idx === 4) return `${Math.round(50 + (rawVal / 255) * 150)}%`;
  if (idx === 7) return `${Math.round(75 + (rawVal / 255) * 100)}%`;
  return `${Math.round((rawVal / 255) * 100)}%`;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${src}`));
    img.src = src;
  });
}

function imageToImageData(img) {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  return { canvas: c, data: g.getImageData(0, 0, img.width, img.height) };
}

function tagRange(atlas, tagName) {
  const t = atlas?.meta?.frameTags?.find((x) => x.name === tagName);
  return t ? { from: t.from, to: t.to } : { from: 0, to: Math.max(0, (atlas?.frames?.length ?? 1) - 1) };
}

export class SpriteStageEngine {
  constructor(baseUrl = './assets/sprites') {
    this.baseUrl = baseUrl;
    this.assets = {};
    this.ready = false;
    this.litCvs = document.createElement('canvas');
    this.litCtx = this.litCvs.getContext('2d');
    this.tesselAction = 'idle_right';
    this.tesselHoldUntil = 0;
    this.loadAll();
  }

  async loadAll() {
    const specs = [
      { id: 'night-station', hasNormal: false },
      { id: 'dusk-shrine', hasNormal: false },
      { id: 'cozy-cat', hasNormal: true },
      { id: 'tessel', hasNormal: true },
    ];
    await Promise.all(
      specs.map(async (sp) => {
        try {
          const atlas = await (await fetch(`${this.baseUrl}/${sp.id}/atlas.json`)).json();
          const sheet = await loadImage(`${this.baseUrl}/${sp.id}/sheet.png`);
          const entry = { atlas, sheet, sheetPixels: null, normalPixels: null };
          if (sp.hasNormal) {
            const normal = await loadImage(`${this.baseUrl}/${sp.id}/normal.png`);
            entry.sheetPixels = imageToImageData(sheet).data;
            entry.normalPixels = imageToImageData(normal).data;
          }
          this.assets[sp.id] = entry;
        } catch {
          // Graceful fallback if offline
        }
      }),
    );
    this.ready = true;
  }

  drawLitFrame(ctx, asset, frameRect, dx, dy, dw, dh, lightMode, lampGlow, lightPos, lightRgb, flipX = false) {
    if (lightMode === 3 || !asset.sheetPixels || !asset.normalPixels) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      if (flipX) {
        ctx.translate(dx + dw, dy);
        ctx.scale(-1, 1);
        ctx.drawImage(asset.sheet, frameRect.x, frameRect.y, frameRect.w, frameRect.h, 0, 0, dw, dh);
      } else {
        ctx.drawImage(asset.sheet, frameRect.x, frameRect.y, frameRect.w, frameRect.h, dx, dy, dw, dh);
      }
      ctx.restore();
      return;
    }

    const { x: sx, y: sy, w, h } = frameRect;
    if (this.litCvs.width !== w || this.litCvs.height !== h) {
      this.litCvs.width = w;
      this.litCvs.height = h;
    }
    const out = this.litCtx.createImageData(w, h);
    const dst = out.data;
    const colData = asset.sheetPixels.data;
    const nrmData = asset.normalPixels.data;
    const sw = asset.sheetPixels.width;

    const lx = lightPos[0];
    const ly = lightPos[1];
    const lz = lightPos[2];
    const lr = lightRgb[0] / 255;
    const lg = lightRgb[1] / 255;
    const lb = lightRgb[2] / 255;
    const amb = lightMode === 2 ? 0.56 : 0.42;
    const strength = 0.65 + lampGlow * 1.35;

    for (let py = 0; py < h; py++) {
      const rowOff = (sy + py) * sw;
      for (let px = 0; px < w; px++) {
        const srcIdx = (rowOff + sx + px) * 4;
        const a = colData[srcIdx + 3];
        const dstIdx = (py * w + px) * 4;
        if (a === 0) {
          dst[dstIdx + 3] = 0;
          continue;
        }
        const nx = (nrmData[srcIdx] / 127.5) - 1;
        const ny = (nrmData[srcIdx + 1] / 127.5) - 1;
        const nz = Math.max(0.05, (nrmData[srcIdx + 2] / 127.5) - 1);

        const vx = lx - (px / w - 0.5) * 2;
        const vy = ly - (py / h - 0.5) * 2;
        const vz = lz;
        const inv = 1 / Math.hypot(vx, vy, vz);
        const ndl = Math.max(0, nx * vx * inv + ny * vy * inv + nz * vz * inv);
        const rim = lightMode === 1 ? Math.pow(1 - Math.min(1, nz), 2) * lampGlow * 0.9 : 0;
        const k = ndl * strength + rim;

        dst[dstIdx] = Math.min(255, colData[srcIdx] * (amb + k * (0.45 + 0.55 * lr)));
        dst[dstIdx + 1] = Math.min(255, colData[srcIdx + 1] * (amb + k * (0.45 + 0.55 * lg)));
        dst[dstIdx + 2] = Math.min(255, colData[srcIdx + 2] * (amb + k * (0.45 + 0.55 * lb)));
        dst[dstIdx + 3] = a;
      }
    }

    this.litCtx.putImageData(out, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (flipX) {
      ctx.translate(dx + dw, dy);
      ctx.scale(-1, 1);
      ctx.drawImage(this.litCvs, 0, 0, w, h, 0, 0, dw, dh);
    } else {
      ctx.drawImage(this.litCvs, 0, 0, w, h, dx, dy, dw, dh);
    }
    ctx.restore();
  }

  render(ctx, W, H, palCss, state, bands, beat, rawParams, timeSec, pal) {
    const worldIdx = Math.min(3, (rawParams[0] * 4) >> 8);
    const charIdx = Math.min(3, (rawParams[1] * 4) >> 8);
    const vizIdx = Math.min(4, (rawParams[2] * 5) >> 8);
    const lightIdx = Math.min(3, (rawParams[3] * 4) >> 8);
    const tempoScale = 0.5 + (rawParams[4] / 255) * 1.5;
    const lampGlow = rawParams[5] / 255;
    const vizMix = rawParams[6] / 255;
    const zoom = 0.75 + (rawParams[7] / 255) * 0.85;
    const rms = Math.min(1, (state.rms || 0) / 255);

    ctx.fillStyle = palCss(0.05, 1);
    ctx.fillRect(0, 0, W, H);

    // 1. Background Pixel World (agent-sprites)
    const worldMap = ['night-station', 'dusk-shrine', 'cozy-cat', null];
    const worldId = worldMap[worldIdx];
    const worldAsset = worldId ? this.assets[worldId] : null;
    if (worldAsset) {
      const tag = worldId === 'cozy-cat' ? 'little_morning' : 'ambience';
      const { from, to } = tagRange(worldAsset.atlas, tag);
      const count = to - from + 1;
      const frameIdx = from + (Math.floor(timeSec * 10 * tempoScale) % count);
      const fr = worldAsset.atlas.frames[frameIdx].frame;
      const scale = Math.max(W / fr.w, H / fr.h) * zoom;
      const dw = Math.round(fr.w * scale);
      const dh = Math.round(fr.h * scale);
      const dx = Math.round((W - dw) * 0.5);
      const dy = Math.round((H - dh) * 0.5);
      const lightRgb = pal?.stops?.[3] ?? [82, 242, 200];
      const lPos = [Math.cos(timeSec * 1.4) * 1.1, Math.sin(timeSec * 1.1) * 0.8 - 0.2, 0.75];
      this.drawLitFrame(ctx, worldAsset, fr, dx, dy, dw, dh, worldId === 'cozy-cat' ? lightIdx : 3, lampGlow, lPos, lightRgb);
    } else {
      // Phosphor Stage backdrop
      const grad = ctx.createRadialGradient(W * 0.5, H * 0.45, 8, W * 0.5, H * 0.5, Math.max(W, H) * 0.65);
      grad.addColorStop(0, palCss(0.35, 0.75));
      grad.addColorStop(1, palCss(0.02, 1));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    }

    // 2. Audio-Reactive Visualizer Overlay
    if (vizIdx !== 4 && vizMix > 0.02) {
      ctx.save();
      ctx.globalAlpha = 0.25 + vizMix * 0.65;
      if (vizIdx === 0) {
        // EQ Skyline
        const barW = W / 16;
        for (let i = 0; i < 16; i++) {
          const bh = Math.max(3, bands[i] * H * 0.42);
          ctx.fillStyle = palCss(0.45 + (i / 16) * 0.5, 0.85);
          ctx.fillRect(Math.floor(i * barW) + 1, H - bh, Math.max(2, Math.floor(barW) - 2), bh);
        }
      } else if (vizIdx === 1) {
        // Firefly Orbits
        for (let i = 0; i < 12; i++) {
          const ang = timeSec * (0.8 + (i % 4) * 0.35) + i * 0.52;
          const rad = Math.min(W, H) * (0.2 + 0.25 * bands[i % 16]);
          const fx = W * 0.5 + Math.cos(ang) * rad;
          const fy = H * 0.46 + Math.sin(ang * 1.3) * rad * 0.7;
          const r = 2 + bands[i % 16] * 5 + beat * 3;
          ctx.fillStyle = palCss(0.65 + (i % 4) * 0.1, 0.9);
          ctx.beginPath();
          ctx.arc(fx, fy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (vizIdx === 2) {
        // Phosphor Scope
        ctx.strokeStyle = palCss(0.9, 0.95);
        ctx.lineWidth = Math.max(2, W / 140);
        ctx.beginPath();
        for (let i = 0; i < 16; i++) {
          const x = (i / 15) * W;
          const y = H * 0.25 + Math.sin(timeSec * 5 + i * 0.6) * bands[i] * H * 0.16;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      } else if (vizIdx === 3) {
        // Beat Halo
        ctx.strokeStyle = palCss(0.85, 0.85);
        ctx.lineWidth = Math.max(2, 2 + beat * 6);
        ctx.beginPath();
        ctx.arc(W * 0.5, H * 0.55, Math.min(W, H) * (0.22 + rms * 0.22 + beat * 0.08), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 3. Foreground Normal-Mapped Character (Tessel / Marmalade)
    if (charIdx !== 3) {
      const lightRgb = lightIdx === 2 ? [255, 196, 118] : (pal?.stops?.[4] ?? [82, 242, 200]);
      const lampAng = timeSec * (1.8 + rms * 2.2);
      const lPos = [Math.cos(lampAng) * 1.15, Math.sin(lampAng) * 0.85 - 0.35, 0.65 + beat * 0.35];

      if (charIdx === 0 || charIdx === 2) {
        const tessel = this.assets.tessel;
        if (tessel) {
          if (beat > 0.55 && timeSec > this.tesselHoldUntil) {
            this.tesselAction = Math.floor(timeSec * 2) % 2 === 0 ? 'burst_right' : 'bloom_right';
            this.tesselHoldUntil = timeSec + 0.55;
          } else if (timeSec > this.tesselHoldUntil) {
            this.tesselAction = rms > 0.2 ? 'hop_right' : rms > 0.08 ? 'scuttle_right' : 'listen_right';
          }
          const { from, to } = tagRange(tessel.atlas, this.tesselAction);
          const count = to - from + 1;
          const frameIdx = from + (Math.floor(timeSec * (8 + rms * 8) * tempoScale) % count);
          const fr = tessel.atlas.frames[frameIdx].frame;
          const size = Math.round(Math.min(W, H) * 0.54 * zoom);
          const bounce = Math.round(beat * size * 0.06);
          const cx = charIdx === 2 ? Math.round(W * 0.35 - size * 0.5) : Math.round((W - size) * 0.5);
          const cy = Math.round(H * 0.92 - size - bounce);
          this.drawLitFrame(ctx, tessel, fr, cx, cy, size, size, lightIdx, lampGlow + beat * 0.4, lPos, lightRgb, false);
          if (charIdx === 2) {
            const cx2 = Math.round(W * 0.65 - size * 0.5);
            this.drawLitFrame(ctx, tessel, fr, cx2, cy, size, size, lightIdx, lampGlow + beat * 0.4, [-lPos[0], lPos[1], lPos[2]], lightRgb, true);
          }
        }
      } else if (charIdx === 1 && worldId !== 'cozy-cat') {
        const cat = this.assets['cozy-cat'];
        if (cat) {
          const { from, to } = tagRange(cat.atlas, 'little_morning');
          const frameIdx = from + (Math.floor(timeSec * 10 * tempoScale) % (to - from + 1));
          const fr = cat.atlas.frames[frameIdx].frame;
          const dw = Math.round(Math.min(W, H) * 0.72 * zoom);
          const dh = Math.round((dw * fr.h) / fr.w);
          const dx = Math.round((W - dw) * 0.5);
          const dy = Math.round(H * 0.92 - dh);
          this.drawLitFrame(ctx, cat, fr, dx, dy, dw, dh, lightIdx, lampGlow + beat * 0.3, lPos, lightRgb);
        }
      }
    }
  }
}
