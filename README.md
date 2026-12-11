# agent-vizard

MPL-2.0 audio-reactive visual synthesizer, 9-scene music-video/GIF renderer, custom GLSL shader stage, and LAN/hardware VJ preview for coding agents — built on [VizardFM](https://github.com/grownseed/vizardfm).

- **Live Broadcast Playground:** https://ehartye.github.io/agent-vizard/
- **Embeddable Cross-Origin Stage:** `https://ehartye.github.io/agent-vizard/embed/vizard-stage.js`
- **Pairs with:** [agent-felucca](https://github.com/ehartye/agent-felucca) (MIT 9-engine synth) and [agent-beeps](https://github.com/ehartye/agent-beeps)

## What It Does

- **10 Visual Engines + 28 Palettes + 15 Momentary VJ Stingers:** *Vizard Hat*, *EYESY Orbit*, *Tek P31 Scope*, *Atari C240*, *LZX Rasterizer*, *DX7 Wireframe*, *Horizon World* (5-layer side-scrolling parallax), *Zenith World* (5-layer vertical aerial world), *Talking Head* (5-layer broadcast TV scene), and *Custom GLSL Shader*.
- **Declarative `vizard/project@1` Timelines:** Author named scenes, discrete world layers (`"main": "Capybara"`, `"sky": "Alien Ship"`), bar/beat-aligned palette crossfades, knob tweens, and beat-drop stingers.
- **Deterministic Offline Rendering:** Pure-Node 2048-point Blackman FFT + 16 logarithmic bands + spectral-flux beat onset + `AutoBpmTracker`, stepped frame-by-frame in headless Chromium and piped into `ffmpeg-static` for `.mp4` (H.264 + AAC), `.gif` (2-pass palette), `.webm`, stills, and labeled `--contact-sheet` PNGs.
- **agent-sprites Layers:** Composite [agent-sprites](https://github.com/ehartye/agent-sprites) build outputs below or above the scene, place the scene in a window or screen with a `stage`, play atlas tags on beats, bars or band hits, and light sprites through their normal maps with the music. See `templates/sprite-stage/` and `skills/vizard-compose/references/sprite-stage.md`.
- **LAN Preview & Hardware SysEx:** Plain-HTTP LAN preview server with 240×240 FM-1 bezel / HD stage, in-browser `Mediabunny` MP4 recording, WebMIDI SysEx output, and `.syx` hardware preset export (`slot 0..23`).

## Live in a web page (0.3.0)

`VizardSource` renders any vizard scene, palette or Custom GLSL shader into a canvas from live audio and note events, for use as a texture or light source inside another renderer (Phaser, three.js, a 2D canvas). It is served at `https://ehartye.github.io/agent-vizard/embed/vizard-source.js`; see [skills/vizard-compose/references/live-source.md](skills/vizard-compose/references/live-source.md).

```js
import { VizardSource } from 'https://ehartye.github.io/agent-vizard/embed/vizard-source.js';
const viz = new VizardSource({ width: 320, height: 180, scene: 'EYESY Orbit', palette: 'Bioluminescent' });
viz.listen(audioNode);           // or viz.pulse(0.8) from note events
requestAnimationFrame(function f(t) { viz.render(t / 1000); requestAnimationFrame(f); });
```

## Quick Start (Node >= 24)

```sh
node scripts/setup.js --json
node scripts/run-managed.js doctor --json
node scripts/run-managed.js init demo.vizard.json --preset "Outrun Cruise" --canvas fm1-4x
node scripts/run-managed.js render demo.vizard.json -o demo.mp4 --contact-sheet demo.sheet.png --json
node scripts/run-managed.js render templates/sprite-stage/window-wizard.vizard.json -o window.mp4 --contact-sheet window.sheet.png --json
```

## License

Released under the [Mozilla Public License 2.0 (MPL-2.0)](LICENSE). See [NOTICE.md](NOTICE.md) for upstream `grownseed/vizardfm` attribution.
