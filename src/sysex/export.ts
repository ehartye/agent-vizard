// SPDX-License-Identifier: MPL-2.0
// Export a vizard/project@1 base patch as a hardware-ready 7-bit MIDI SysEx (.syx) preset for VizardFM.

import { writeFileSync } from 'node:fs';
import {
  crc16,
  packUserPreset,
  sysexDecode,
  sysexEncode,
} from '../../vendor/vizardfm/bbs/src/protocol.js';
import { PALETTES, SCENES, VIZ_FLAG, resolvePalette, resolvePreset, resolveScene, resolveSceneParams } from '../catalog/scenes.ts';
import { VizardError } from '../errors.ts';
import type { VizardProject } from '../schema/project.ts';

export interface SysexExportResult {
  outputPath: string;
  slotId: number;
  name: string;
  sceneId: number;
  sceneName: string;
  paletteId: number;
  paletteName: string;
  rawBytes: number;
  sysexBytes: number;
  crc16Hex: string;
}

export function buildPresetSysex(
  project: VizardProject,
  opts: { slotId?: number; name?: string } = {},
): { sysex: Uint8Array; raw: Uint8Array; meta: Omit<SysexExportResult, 'outputPath'> } {
  const slotId = opts.slotId ?? 0;
  if (!Number.isInteger(slotId) || slotId < 0 || slotId > 23) {
    throw new VizardError('E_ARGS', `Hardware preset slot must be 0..23 (got ${slotId})`);
  }

  let sceneId = 0;
  let paletteId = 0;
  let params = [128, 128, 96, 160, 128, 128, 64, 128];
  let flags = VIZ_FLAG.FX_TRAILS | VIZ_FLAG.BEAT_PUNCH;

  if (project.patch.preset) {
    const p = resolvePreset(project.patch.preset);
    sceneId = p.sceneId;
    paletteId = p.paletteId;
    params = [...p.params];
    flags = p.flags;
  }
  if (project.patch.scene !== undefined) sceneId = resolveScene(project.patch.scene).id;
  if (project.patch.palette !== undefined) paletteId = resolvePalette(project.patch.palette).id;
  params = resolveSceneParams(sceneId, project.patch.params, params, project.patch.rawParams);

  if (project.patch.flags) {
    const fl = project.patch.flags;
    if (fl.trails !== undefined) flags = fl.trails ? flags | VIZ_FLAG.FX_TRAILS : flags & ~VIZ_FLAG.FX_TRAILS;
    if (fl.beatPunch !== undefined) flags = fl.beatPunch ? flags | VIZ_FLAG.BEAT_PUNCH : flags & ~VIZ_FLAG.BEAT_PUNCH;
    if (fl.lfoDrift !== undefined) flags = fl.lfoDrift ? flags | VIZ_FLAG.LFO_DRIFT : flags & ~VIZ_FLAG.LFO_DRIFT;
    if (fl.symmetry !== undefined) {
      const sym = fl.symmetry === '4-way' ? 2 : fl.symmetry === '2-way' ? 1 : 0;
      flags = (flags & ~VIZ_FLAG.SYM_MASK) | (sym << VIZ_FLAG.SYM_SHIFT);
    }
  }

  const name = (opts.name ?? project.title ?? SCENES[sceneId].name).replace(/[^\x20-\x7e]/g, '').slice(0, 23) || 'VIZARD PRESET';

  const raw = packUserPreset({
    slotId,
    sceneId,
    paletteId,
    params,
    flags,
    name,
  });
  const sysex = sysexEncode(raw);

  // Self-verify round-trip + CRC-16
  const decoded = sysexDecode(sysex);
  if (!decoded || decoded.length !== raw.length) {
    throw new VizardError('E_RENDER', 'SysEx round-trip verification failed');
  }
  const body = decoded.subarray(4, 130);
  const crcVal = crc16(body, 126);
  const storedCrc = new DataView(decoded.buffer, decoded.byteOffset + 130, 2).getUint16(0, true);
  if (crcVal !== storedCrc) {
    throw new VizardError('E_RENDER', `SysEx CRC-16 mismatch: computed=${crcVal}, stored=${storedCrc}`);
  }

  return {
    sysex,
    raw,
    meta: {
      slotId,
      name,
      sceneId,
      sceneName: SCENES[sceneId].name,
      paletteId,
      paletteName: PALETTES[paletteId].name,
      rawBytes: raw.length,
      sysexBytes: sysex.length,
      crc16Hex: crcVal.toString(16).padStart(4, '0'),
    },
  };
}

export function writePresetSysex(
  project: VizardProject,
  outputPath: string,
  opts: { slotId?: number; name?: string } = {},
): SysexExportResult {
  const { sysex, meta } = buildPresetSysex(project, opts);
  writeFileSync(outputPath, sysex);
  return { outputPath, ...meta };
}
