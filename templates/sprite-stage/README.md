# Sprite stage template: Window Wizard

A vizard scene seen through the arched window of an agent-sprites study, with a wizard who casts on strong beats and is lit through his normal map by the audio lamp.

- `window-wizard.vizard.json`: the vizard project (synthetic groove, so it renders without a WAV).
- `art/generate.mjs` and `art/sprite-project.json`: the agent-sprites generator and build config.
- `art/build/`: the committed agent-sprites build output that the project reads through `sprite-manifest.json`.

Render it:

```sh
vizard render templates/sprite-stage/window-wizard.vizard.json -o window.mp4 --contact-sheet window.sheet.png --json
```

Rebuild the art after editing the generator, with the agent-sprites CLI from the `art/` folder:

```sh
sprite build sprite-project.json --json
```

The room is drawn in cell `room` with its window left transparent; the wizard's `idle` and `cast` frames are drawn in same-sized cells, so both layers use `x: 0, y: 0` and stay aligned.
