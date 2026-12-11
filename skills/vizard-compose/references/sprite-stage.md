# Sprite layers and the stage

A `vizard/project@1` file can composite **agent-sprites** pixel art with the vizard scene in `vizard render`.
Sprites sit below or above the scene, and the scene can be placed in a rectangle: a window, a screen, a crystal ball.
Everything is decided in Node before rendering, so renders stay deterministic and the telemetry digest covers the art.

## Files

Point a sprite at an agent-sprites build's `sprite-manifest.json` (from `sprite build`).
vizard reads `files.sheet`, `files.atlas` and, when present, `files.normalSheet`.
It checks each file against the manifest's `integrity` record, so rebuild the sprite after editing its PNG by hand.
Without a manifest, give `sheet` and `atlas` (and optionally `normalSheet`) paths instead.
Paths resolve from the project file's folder. A missing, mismatched or undecodable file stops the render.

## Stage

```json
"canvas": { "width": 480, "height": 270, "outputWidth": 960, "outputHeight": 540, "upscaleFilter": "neighbor" },
"stage": {
  "background": "#222034",
  "viz": { "x": 90, "y": 30, "width": 120, "height": 165, "pixelSize": 2, "opacity": 1, "blend": "source-over" }
}
```

- Coordinates are render-canvas pixels. With pixel art drawn at `scale` 5, keep `x`, `y`, `width` and `height` multiples of 5.
- `viz` defaults to the whole canvas. The scene renders at `width / pixelSize` by `height / pixelSize` and is enlarged without smoothing, so `pixelSize` equal to the sprite scale matches the art's pixel grid. Smaller values keep scope lines and text crisper.
- `blend`: `source-over`, `screen`, `lighter`, `multiply`, `overlay` or `soft-light`. VizardFM scenes paint an opaque background, so a scene laid over art needs `screen` or `lighter` to let the art through.
- Without a `stage` block, sprites still work: the scene fills the canvas.

## Sprites

```json
"sprites": [
  { "id": "room", "manifest": "art/build/sprite-manifest.json", "tag": "room", "scale": 5, "layer": "above" },
  {
    "id": "wizard", "manifest": "art/build/sprite-manifest.json", "tag": "idle", "scale": 5,
    "playback": "beat",
    "reactions": [{ "on": "beat", "threshold": 200, "tag": "cast", "holdBeats": 1 }],
    "bounce": { "on": { "band": 2 }, "pixels": 1 },
    "light": { "mode": "audio-lamp", "glow": 0.5 }
  }
]
```

| Field | Meaning |
|---|---|
| `id` | Lowercase name, unique in the project; timeline cues use it. |
| `tag` | Atlas tag to play. Defaults to the first tag in the atlas (tags are listed alphabetically), so name it. |
| `x`, `y`, `scale` | Top-left corner in canvas pixels and an integer enlargement. Trimmed atlas frames keep their offsets. |
| `layer` | `below` or `above` the scene (default `above`). Draw order follows the array. |
| `opacity`, `blend`, `flipX`, `visible` | Drawing options. |
| `playback` | `loop` (atlas frame durations, default), `beat`, `step` (16th note), `bar` (one frame per musical unit) or `hold` (first frame). |
| `speed` | Playback multiplier. |
| `reactions` | Up to 8. `on` is `beat`, `rms` or `{ "band": 0..15 }`; a rising crossing of `threshold` (defaults: beat 160, rms 128, band 160, on 0..255) plays `tag`. The hold defaults to one pass of the tag, or set `holdBeats` or `holdSec`. A reaction does not restart while one is playing. |
| `bounce` | Lifts the sprite by up to `pixels` art pixels with `beat`, `rms` or a band. |
| `light` | Audio-reactive normal-map lighting: `audio-lamp`, `beat-rim` or `warm-lantern`, with `glow` 0..1 and an optional `color` (default: the current palette). Needs a normal sheet; build the sprite with `"normal": true` and give shapes `surface.normal` relief. |

Layers that share one sheet (a room and a character drawn in same-sized cells) can each name the same manifest with a different tag. Drawing a character in a full-scene cell keeps it aligned with the room at `x: 0, y: 0`.

## Timeline cues

```json
{ "bar": 5, "tweenBeats": 4, "sprites": { "car": { "x": 300 }, "wizard": { "tag": "bow" } } }
```

A cue can set a sprite's `tag` (restarts it), `visible`, `opacity`, `x` and `y`. Moves tween over the cue's `tweenSec` or `tweenBeats`. Cues may name only declared sprite ids, and tags must exist in the atlas.

## Limits

- `vizard preview` and `vizard sysex` play the base patch only and print a warning when a project has sprites or a stage.
- Sprite projects fold their layout and asset bytes into `telemetrySha256`; projects without sprites keep the same digest as before.
- See `templates/sprite-stage/` for a complete example and its agent-sprites generator.
