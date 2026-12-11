// SPDX-License-Identifier: MPL-2.0
// The browser VizardSource resolves names exactly as the Node catalog does.
import { describe, expect, it } from 'vitest';
import { PALETTES, SCENES, resolvePalette, resolveSceneParams, resolveStingerMask, STINGERS } from '../src/catalog/scenes.ts';
import * as source from '../src/browser/vizard-source.js';

describe('VizardSource name resolution matches the catalog', () => {
  it('resolves every scene and palette name to the same index', () => {
    expect(source.SCENES).toEqual(SCENES.map((s) => s.name));
    expect(source.PALETTES).toEqual(PALETTES.map((p) => p.name));
    for (const s of SCENES) expect(source.resolveScene(s.name)).toBe(s.id);
    for (const p of PALETTES) expect(source.resolvePalette(p.name)).toBe(resolvePalette(p.name).id);
  });

  it('encodes every discrete layer option and continuous label like resolveSceneParams', () => {
    let checked = 0;
    for (const scene of SCENES) {
      scene.paramLabels.forEach((label, idx) => {
        const options = scene.discreteOptions[idx];
        if (options) {
          for (const opt of options) {
            expect(source.resolveParams(scene.id, { [label]: opt })).toEqual(resolveSceneParams(scene.id, { [label]: opt }));
            checked++;
          }
        } else {
          expect(source.resolveParams(scene.id, { [label]: 0.4 })).toEqual(resolveSceneParams(scene.id, { [label]: 0.4 }));
          checked++;
        }
      });
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('builds the same stinger masks and rejects unknown names with the valid list', () => {
    for (const st of STINGERS) expect(source.stingerMask([st.name])).toBe(resolveStingerMask([st.name]));
    expect(source.stingerMask(['RGB', 'Mir X'])).toBe(resolveStingerMask(['RGB', 'Mir X']));
    expect(() => source.resolveScene('Nope')).toThrow(/Scenes: Vizard Hat/);
    expect(() => source.resolveParams(7, { ground: 'Mountains' })).toThrow(/Mountains\/Rivers/);
  });
});
