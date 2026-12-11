// SPDX-License-Identifier: MPL-2.0
// Load agent-sprites build outputs (sprite-manifest.json or a sheet + Aseprite atlas pair) for sprite layers.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { VizardError } from '../errors.ts';
import type { VizardSprite } from '../schema/project.ts';

export interface SpriteAtlasFrame {
  /** Source rectangle in the sheet. */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Offset of the (possibly trimmed) rectangle inside the untrimmed source frame. */
  ox: number;
  oy: number;
  /** Untrimmed source frame size. */
  srcW: number;
  srcH: number;
  durationMs: number;
}

export interface SpriteAtlasTag {
  from: number;
  to: number;
  direction: 'forward' | 'reverse' | 'pingpong' | 'pingpong_reverse';
}

export interface LoadedSpriteAsset {
  sheetPath: string;
  normalPath: string | null;
  sheetSize: { width: number; height: number };
  frames: SpriteAtlasFrame[];
  tags: Record<string, SpriteAtlasTag>;
  /** Tag names in atlas order. */
  tagOrder: string[];
  sha256: string;
}

interface AsepriteFrame {
  frame: { x: number; y: number; w: number; h: number };
  spriteSourceSize?: { x: number; y: number; w: number; h: number };
  sourceSize?: { w: number; h: number };
  duration?: number;
}

interface AsepriteAtlas {
  frames: AsepriteFrame[] | Record<string, AsepriteFrame>;
  meta?: { frameTags?: Array<{ name: string; from: number; to: number; direction?: string }> };
}

function fail(id: string, message: string): never {
  throw new VizardError('E_SPRITE', `Sprite "${id}": ${message}`);
}

function readPngSize(id: string, path: string, bytes: Buffer): { width: number; height: number } {
  const sig = '89504e470d0a1a0a';
  if (bytes.length < 24 || bytes.subarray(0, 8).toString('hex') !== sig || bytes.subarray(12, 16).toString('ascii') !== 'IHDR') {
    fail(id, `${basename(path)} is not a PNG file`);
  }
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function requireFile(id: string, path: string, what: string): Buffer {
  if (!existsSync(path)) {
    throw new VizardError('E_NOT_FOUND', `Sprite "${id}": ${what} not found: ${path}`);
  }
  return readFileSync(path);
}

function verifyIntegrity(
  id: string,
  integrity: Record<string, { bytes?: number; sha256?: string }> | undefined,
  name: string,
  bytes: Buffer,
): void {
  const rec = integrity?.[name];
  if (!rec) return;
  if (rec.bytes !== undefined && rec.bytes !== bytes.length) {
    fail(id, `${name} is ${bytes.length} bytes but its manifest records ${rec.bytes}; rebuild the sprite or update the manifest`);
  }
  if (rec.sha256 !== undefined && createHash('sha256').update(bytes).digest('hex') !== rec.sha256) {
    fail(id, `${name} does not match the sha256 in its manifest; rebuild the sprite or update the manifest`);
  }
}

function parseAtlas(id: string, atlasPath: string, raw: Buffer, sheetSize: { width: number; height: number }) {
  let atlas: AsepriteAtlas;
  try {
    atlas = JSON.parse(raw.toString('utf8')) as AsepriteAtlas;
  } catch (err) {
    fail(id, `atlas ${basename(atlasPath)} is not valid JSON (${err instanceof Error ? err.message : String(err)})`);
  }
  const list = Array.isArray(atlas.frames) ? atlas.frames : Object.values(atlas.frames ?? {});
  if (list.length === 0) fail(id, `atlas ${basename(atlasPath)} has no frames`);
  const frames: SpriteAtlasFrame[] = list.map((f, i) => {
    const r = f?.frame;
    if (!r || ![r.x, r.y, r.w, r.h].every((n) => Number.isInteger(n) && n >= 0) || r.w === 0 || r.h === 0) {
      fail(id, `atlas frame ${i} has no valid "frame" rectangle`);
    }
    if (r.x + r.w > sheetSize.width || r.y + r.h > sheetSize.height) {
      fail(id, `atlas frame ${i} (${r.x},${r.y} ${r.w}x${r.h}) lies outside the ${sheetSize.width}x${sheetSize.height} sheet`);
    }
    const sss = f.spriteSourceSize ?? { x: 0, y: 0, w: r.w, h: r.h };
    const src = f.sourceSize ?? { w: r.w, h: r.h };
    const duration = typeof f.duration === 'number' && f.duration > 0 ? f.duration : 100;
    return { sx: r.x, sy: r.y, sw: r.w, sh: r.h, ox: sss.x, oy: sss.y, srcW: src.w, srcH: src.h, durationMs: duration };
  });
  const tags: Record<string, SpriteAtlasTag> = {};
  const tagOrder: string[] = [];
  for (const t of atlas.meta?.frameTags ?? []) {
    if (!Number.isInteger(t.from) || !Number.isInteger(t.to) || t.from < 0 || t.to >= frames.length || t.from > t.to) {
      fail(id, `atlas tag "${t.name}" has an invalid frame range ${t.from}..${t.to}`);
    }
    const direction =
      t.direction === 'reverse' || t.direction === 'pingpong' || t.direction === 'pingpong_reverse' ? t.direction : 'forward';
    tags[t.name] = { from: t.from, to: t.to, direction };
    tagOrder.push(t.name);
  }
  return { frames, tags, tagOrder };
}

/** Resolve and validate one sprite layer's files. Missing or inconsistent files are hard errors. */
export function loadSpriteAsset(sprite: VizardSprite, baseDir: string): LoadedSpriteAsset {
  const id = sprite.id;
  let sheetPath: string;
  let atlasPath: string;
  let normalPath: string | null = null;
  let integrity: Record<string, { bytes?: number; sha256?: string }> | undefined;
  let integrityNames: { sheet: string; atlas: string; normal?: string } | null = null;

  if (sprite.manifest) {
    const manifestPath = resolve(baseDir, sprite.manifest);
    const manifestRaw = requireFile(id, manifestPath, 'manifest');
    let manifest: {
      format?: string;
      files?: Record<string, string>;
      integrity?: Record<string, { bytes?: number; sha256?: string }>;
    };
    try {
      manifest = JSON.parse(manifestRaw.toString('utf8'));
    } catch (err) {
      fail(id, `manifest is not valid JSON (${err instanceof Error ? err.message : String(err)})`);
    }
    if (manifest.format !== 'agent-sprites-build-manifest') {
      fail(id, `${basename(manifestPath)} is not an agent-sprites build manifest (format "${manifest.format ?? 'missing'}")`);
    }
    const files = manifest.files ?? {};
    if (!files.sheet || !files.atlas) fail(id, 'manifest lists no "sheet" and "atlas" files');
    const dir = dirname(manifestPath);
    sheetPath = resolve(dir, files.sheet);
    atlasPath = resolve(dir, files.atlas);
    if (files.normalSheet) normalPath = resolve(dir, files.normalSheet);
    integrity = manifest.integrity;
    integrityNames = { sheet: files.sheet, atlas: files.atlas, ...(files.normalSheet ? { normal: files.normalSheet } : {}) };
  } else {
    sheetPath = resolve(baseDir, sprite.sheet!);
    atlasPath = resolve(baseDir, sprite.atlas!);
    if (sprite.normalSheet) normalPath = resolve(baseDir, sprite.normalSheet);
  }

  const sheetBytes = requireFile(id, sheetPath, 'sheet');
  const atlasBytes = requireFile(id, atlasPath, 'atlas');
  const normalBytes = normalPath ? requireFile(id, normalPath, 'normal sheet') : null;
  if (integrityNames) {
    verifyIntegrity(id, integrity, integrityNames.sheet, sheetBytes);
    verifyIntegrity(id, integrity, integrityNames.atlas, atlasBytes);
    if (integrityNames.normal && normalBytes) verifyIntegrity(id, integrity, integrityNames.normal, normalBytes);
  }

  const sheetSize = readPngSize(id, sheetPath, sheetBytes);
  if (normalPath && normalBytes) {
    const ns = readPngSize(id, normalPath, normalBytes);
    if (ns.width !== sheetSize.width || ns.height !== sheetSize.height) {
      fail(id, `normal sheet is ${ns.width}x${ns.height} but the colour sheet is ${sheetSize.width}x${sheetSize.height}`);
    }
  }
  const { frames, tags, tagOrder } = parseAtlas(id, atlasPath, atlasBytes, sheetSize);

  const hash = createHash('sha256');
  hash.update(sheetBytes);
  hash.update(atlasBytes);
  if (normalBytes) hash.update(normalBytes);

  return { sheetPath, normalPath, sheetSize, frames, tags, tagOrder, sha256: hash.digest('hex') };
}
