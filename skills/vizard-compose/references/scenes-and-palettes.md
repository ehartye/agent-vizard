# VizardFM Scenes, Layers, Palettes, and GLSL Uniforms Reference

## 10 Visual Engines (`scene` name or ID `0..9`)

| ID | Scene Name | Parameters (`params` named keys or `k1..k8`) |
|---|---|---|
| 0 | `Vizard Hat` | `motion`, `colors`, `backdrop`, `style`, `react`, `speed`, `gap`, `scale` |
| 1 | `EYESY Orbit` | `shapes`, `radius`, `spin`, `trails`, `zoom`, `size`, `color`, `morph` |
| 2 | `Tek P31 Scope` | `freq-x`, `freq-y`, `phase`, `persist`, `drift`, `fm-mod`, `bloom`, `grid` |
| 3 | `Atari C240` | `width`, `height`, `rings`, `trails`, `cycle`, `shape`, `bold`, `pulse` |
| 4 | `LZX Rasterizer` | `warp`, `lines`, `poster`, `key`, `feedback`, `scroll`, `freq`, `sync` |
| 5 | `DX7 Wireframe` | `ratio`, `index`, `tilt`, `trails`, `speed`, `spread`, `depth`, `glow` |
| 6 | `Horizon World` | `main`, `bg`, `landscape`, `sky`, `visualizer`, `speed`, `opacity`, `zoom` |
| 7 | `Zenith World` | `main`, `bg`, `tropo`, `ground`, `visualizer`, `speed`, `opacity`, `zoom` |
| 8 | `Talking Head` | `host`, `desk`, `ad-screen`, `backdrop`, `atmo`, `speed`, `opacity`, `zoom` |
| 9 | `Custom GLSL Shader` | `u_knob1` .. `u_knob8` |

## Named Discrete Layer Options

- **Vizard Hat:**
  - `motion`: `3D Carousel`, `Slide Out`, `Undulate`, `Flip Stack`, `EQ Pulse`, `Orbit Fan`, `Accordion`, `Cascade`
  - `colors`: `Cycle Down`, `Cycle Up`, `Beat Shift`, `Palette Map`, `Logo Classic`, `Palette Cycle`, `Audio Heat`, `Neon Split`
  - `backdrop`: `Synth Grid`, `Radial Glow`, `Starfield`, `Prism Aura`, `Scanlines`, `Pulse Rings`, `Diag Stripes`, `Spectrum Wall`
  - `style`: `Double Depth`, `Neon Outline`, `Split Shade`, `Ghost Echo`, `LED Blocks`, `D3 Extrude`, `Floor Mirror`, `Flat Crisp`
- **Horizon World:**
  - `main`: `None`, `Muscle Car`, `Groover`, `Cowboy`, `Motorbike`, `Dirt Bike`, `Penny-Farthing`, `Cloud Rider`, `Capybara`, `Robot`
  - `bg`: `None`, `Trees`, `Street Life`, `Animals`, `Shapes`, `Singing Choir`, `Bird Flocks`, `Bunnies`, `Traffic`, `Ball Toss`
  - `landscape`: `None`, `Mountains`, `City`, `Beach & Ocean`, `Psychedelic`, `Cloud Sea`, `Giant Robots`, `Giant Faces`, `Morphing Blobs`
  - `sky`: `None`, `Sun & Clouds`, `Rainy Night`, `Deep Space`, `Fireworks`, `Snowy Sky`, `Alien Ship`, `Tornado Eye`, `Bubbles`
  - `visualizer`: `None`, `Bars`, `Waveform`, `3D Mesh`, `Vectorscope`, `Radial Halo`, `3D Tunnel`, `Waterfall`, `Liquid Mesh`
- **Zenith World:**
  - `main`: `None`, `Plane`, `Helicopter`, `UFO`, `Phoenix`, `Big Bee`, `Flying Pig`, `3 Circles`, `Groover`
  - `bg`: `None`, `Monsters`, `Invaders`, `Birds`, `Planes`, `Small UFOs`, `Winged Sheep`, `Flies`, `Game of Life`
  - `tropo`: `None`, `Sparse Clouds`, `Dense Clouds`, `Bubbles`, `Speed Streaks`, `Lasers`, `Explosions`, `Wind Gusts`, `Flying Leaves`
  - `ground`: `None`, `Cityscape`, `Mountains`, `Trees`, `Giant Ship`, `Army Vehicles`, `Ocean`, `Zig-Zags`, `Matrix Text`
  - `visualizer`: `None`, `Bars`, `Waveform`, `3D Mesh`, `Vectorscope`, `Radial Halo`, `3D Tunnel`, `Waterfall`, `Liquid Mesh`
- **Talking Head:**
  - `host`: `None`, `News Anchor`, `Charlie`, `Monster`, `Robot`, `Clown`, `Frog`, `Giant Baby`, `Ghost`
  - `desk`: `None`, `News Desk`, `DJ Booth`, `Synth Console`, `Podium`, `Bar Counter`, `Arcade Cabinet`, `Control Panel`, `Cauldron Altar`
  - `ad-screen`: `None`, `BUY NOW!`, `Breaking News`, `OBEY`, `Free Pizza`, `Call 555`, `Test Pattern`, `Soda Pop`, `Vote Yes`
  - `backdrop`: `None`, `Velvet Curtain`, `Fire`, `Crowd`, `City Skyline`, `Sunburst Rays`, `Starfield`, `Brick Wall`, `Audio Wall`
  - `atmo`: `None`, `Smoke`, `Wind & Leaves`, `Rain`, `Confetti`, `CRT Glitch`, `Spotlights`, `Snow`, `Camera Flashes`

## 15 Momentary VJ Stingers

`Invert`, `Flash`, `Zoom`, `Glitch`, `Spin`, `Strobe`, `Solar`, `Mosaic`, `RGB`, `Mir X`, `Mir Y`, `Smear`, `Noise`, `Hue`, `Drop`

## Custom GLSL Fragment Shader Uniforms (`scene: "Custom GLSL Shader"`)

```glsl
precision highp float;
uniform vec2 u_res;
uniform float u_time;
uniform float u_rms;
uniform float u_beat;
uniform float u_bands[16];
uniform float u_knob1, u_knob2, u_knob3, u_knob4;
uniform float u_knob5, u_knob6, u_knob7, u_knob8;
```
