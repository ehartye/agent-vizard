// SPDX-License-Identifier: MPL-2.0
// The browser VizardSource resolves names exactly as the Node catalog does.
import { describe, expect, it } from 'vitest';
import { PALETTES, SCENES, STINGERS, resolvePalette, resolveScene, resolveSceneParams, resolveStingerMask } from '../src/catalog/scenes.ts';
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

  it('matches the catalog on numbers above 1, zoom and scale encodings, aliases and knob keys', () => {
    const cases: Array<[string, Record<string, string | number> | number[]]> = [];
    for (const scene of SCENES) {
      scene.paramLabels.forEach((label, idx) => {
        if (scene.discreteOptions[idx]) {
          cases.push([scene.name, { [label]: 1 }]);
          return;
        }
        for (const v of [0, 0.25, 1, 1.5, 2, 37, 150, 200, 255]) cases.push([scene.name, { [label]: v }]);
      });
      for (const key of ['k1', 'k8', 'knob3', 'u-knob-4', 'p0', 'p7']) cases.push([scene.name, { [key]: 200 }]);
      cases.push([scene.name, [0, 0.5, 1, 2, 128, 255, 0.1, 64]]);
    }
    for (const alias of ['bg', 'tropo', 'atmo', 'viz', 'ad']) {
      for (const scene of SCENES) {
        let ok = true;
        try {
          resolveSceneParams(scene.id, { [alias]: 0 });
        } catch {
          ok = false;
        }
        if (ok) cases.push([scene.name, { [alias]: 0 }]);
      }
    }
    const outcome = (fn: () => number[]) => {
      try {
        return fn();
      } catch {
        return 'error';
      }
    };
    let errors = 0;
    for (const [sceneName, input] of cases) {
      const id = source.resolveScene(sceneName);
      const theirs = outcome(() => resolveSceneParams(id, input));
      if (theirs === 'error') errors++;
      expect(outcome(() => source.resolveParams(id, input)), `${sceneName} ${JSON.stringify(input)}`).toEqual(theirs);
    }
    expect(errors).toBeLessThan(cases.length / 4);
    expect(cases.length).toBeGreaterThan(300);
    for (const alias of ['scope', 'zenith', 'glsl', 'talking-head', 'hat', '3']) expect(source.resolveScene(alias)).toBe(resolveScene(alias).id);
    for (const name of ['bio', 'mono', '2']) expect(source.resolvePalette(name)).toBe(resolvePalette(name).id);
    for (const alias of ['rgb-split', 'mirror-x', 'beat-drop', 'phosphor-flash']) expect(source.stingerMask([alias])).toBe(resolveStingerMask([alias]));
  });

  it('builds the same stinger masks and rejects unknown names with the valid list', () => {
    for (const st of STINGERS) expect(source.stingerMask([st.name])).toBe(resolveStingerMask([st.name]));
    expect(source.stingerMask(['RGB', 'Mir X'])).toBe(resolveStingerMask(['RGB', 'Mir X']));
    expect(() => source.resolveScene('Nope')).toThrow(/Scenes: Vizard Hat/);
    expect(() => source.resolveParams(7, { ground: 'Mountains' })).toThrow(/Mountains\/Rivers/);
  });
});
