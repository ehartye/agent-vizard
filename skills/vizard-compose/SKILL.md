---
name: vizard-compose
description: Compose audio-reactive music videos, 240x240 FM-1 retro screen animations, looping GIFs, and custom GLSL shader visuals from WAV files (including agent-felucca and agent-beeps tracks) using agent-vizard.
when_to_use: Use when asked to make a music video, audio visualizer, 240x240 FM-1 screen animation, retro CRT/oscilloscope/Horizon World/Talking Head visual, or looping GIF/MP4 for a synth track or WAV. Not for recording web-app UI walkthroughs or narrated marketing screencasts (use agent-vids).
---

# agent-vizard compose

Author declarative `vizard/project@1` JSON timelines that drive VizardFM's 9 dual-target visual engines + Custom GLSL shaders from any WAV file (or built-in synthetic groove), render deterministic `.mp4`/`.gif`/`.webm` outputs + visual contact sheets, preview live on LAN, or export `.syx` hardware presets.

Resolve `<plugin-root>` as two directories above `vizard-compose/`. Write `vizard` below for:
`node "<plugin-root>/scripts/run-managed.js"`

## Workflow

1. **Inspect audio first:** If rendering for a WAV file (e.g., from `agent-felucca` or `agent-beeps`), analyze it to measure duration, BPM, RMS, and beat hits:
   ```sh
   vizard analyze track.wav --json
   ```
   Set `audio.bpm` from the pattern when the track comes from `agent-felucca` (its `felucca/pattern@1` file states the `bpm`). A `track.wav.meta.json` sidecar with a `bpm` is read automatically when one exists, or name it with `audio.feluccaMeta`.
2. **Choose scenes, layers, and palettes deliberately:** Run `vizard scenes`, `vizard palettes`, `vizard presets`, or read [references/scenes-and-palettes.md](references/scenes-and-palettes.md).
   - Pick a visual arc that fits the track's sections (e.g., open on *Tek P31 Scope* or *Horizon World*, crossfade palettes on bar 5, switch world layers on the chorus, and use momentary VJ stingers like `RGB` or `Glitch` sparingly on downbeats or fills — avoid strobing every beat).
   - Use `canvas.preset`: `"fm1"` (`240x240`), `"fm1-4x"` (`240x240` pixel-crisp upscaled 4x to `960x960`), `"720p"`, `"1080p"`, `"square-hd"`, or `"vertical-hd"`.
   - To put **agent-sprites** pixel art in the video, add `sprites` (built `sprite-manifest.json` files) and a `stage` that places the scene in a window, screen or other opening. Read [references/sprite-stage.md](references/sprite-stage.md) first; `templates/sprite-stage/` is a complete example.
3. **Scaffold or write `<project>.vizard.json` and validate:**
   ```sh
   vizard init video.vizard.json --preset "Outrun Cruise" --wav track.wav --canvas fm1-4x
   vizard validate video.vizard.json --json
   ```
4. **Render with a contact sheet and visually inspect:**
   ```sh
   vizard render video.vizard.json -o out.mp4 --contact-sheet out.sheet.png --json
   ```
   Open `out.sheet.png` with the Read tool to verify framing, contrast, palette progression, and scene transitions before delivering.
5. **Optional LAN preview or hardware SysEx export:**
   - Live interactive review & WebMIDI FM-1 sync: `vizard preview video.vizard.json` (base patch only: sprites and the stage need `vizard render`)
   - Hardware VizardFM preset slot (`0..23`): `vizard sysex video.vizard.json -o preset.syx --slot 0`

## Live in a web page

When the visuals must run live inside another page or game (a Phaser or three.js texture, a light colour, a canvas layer driven by note events) rather than be exported, use VizardSource: read [references/live-source.md](references/live-source.md).
