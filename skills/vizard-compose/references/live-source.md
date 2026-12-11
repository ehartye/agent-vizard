# VizardSource: vizard as a live picture source in a web page

`src/browser/vizard-source.js` renders any vizard scene, palette or Custom GLSL shader into a canvas, frame by frame,
from live audio and from note events. Use it when a web page, game or interactive piece needs vizard's visuals
*inside its own renderer* (a Phaser or three.js texture, a light colour, a 2D canvas layer) rather than as an
exported video. GitHub Pages serves it at `https://ehartye.github.io/agent-vizard/embed/vizard-source.js`.

```js
import { VizardSource } from 'https://ehartye.github.io/agent-vizard/embed/vizard-source.js';

const viz = new VizardSource({ width: 320, height: 180, scene: 'Zenith', palette: 'Bioluminescent',
  params: { main: 'Phoenix', ground: 'Mountains/Rivers' }, flags: { trails: true, symmetry: '2-way' } });
viz.listen(analysedNode);                 // vizard's 16-band FFT, RMS and onset on any AudioNode
synth.onNote(({ vel }) => viz.pulse(vel / 127));   // exact beats from note events
function frame(t) {
  viz.render(t / 1000);                   // draws into viz.canvas
  texture.refresh();                      // e.g. a Phaser CanvasTexture made from viz.canvas
  light.setColor(rgbToInt(viz.paletteColor(0.85)));
  requestAnimationFrame(frame);
}
```

| Call | Does |
|---|---|
| `new VizardSource({ width, height, canvas?, scene, palette, params, flags, glsl?, bpm? })` | Names as in `.vizard.json`: scenes, palettes, parameter labels and layer option names; unknown names throw with the valid list. |
| `listen(audioNode)` | Analyse a node with the same AudioHub the Broadcast Playground uses. Listens only; never connects to the speakers. |
| `pulse(strength)` | Inject a beat (0..1) from a note event. It decays like an analysed onset. |
| `stinger(names, seconds)` / `hold(names, on)` | Fire stingers (`'RGB'`, `['Mir X', 'Hue']`) for a time, or hold them. |
| `setScene`, `setPalette` (crossfades), `setParams`, `setFlags`, `setGlsl(source)` | Live changes; `setGlsl` returns `{ ok, error }`. |
| `paletteColor(t)` | `[r, g, b]` of the palette on screen at `t` (0 dark .. 1 bright), for lights and tints. |
| `state` / `render(timeSec)` | `{ bands, rms, beatPulse }` used for the frame, for driving other things in step. |
| `resize(w, h)`, `destroy()` | Change the render size; disconnect the analysers. |

Notes

- One `VizardSource` is one WebGL context. Browsers cap live contexts (Chromium: about 16), so share one source
  between several sprites and textures rather than making one per object.
- Keep the source small (320x180 or less) and scale it up in the host renderer; vizard's look is low resolution.
- The module is MPL-2.0 and imports the unmodified VizardFM files from the same site.
- `tests/browser-source.test.ts` keeps its name resolution identical to the CLI catalog.
