// SPDX-License-Identifier: MPL-2.0
// Strict Zod schema for vizard/project@1 declarative audio-reactive visual timelines.

import { z } from 'zod';
import { VizardError } from '../errors.ts';

export const CANVAS_PRESETS = {
  fm1: { renderWidth: 240, renderHeight: 240, outputWidth: 240, outputHeight: 240, upscaleFilter: 'neighbor' as const },
  'fm1-4x': { renderWidth: 240, renderHeight: 240, outputWidth: 960, outputHeight: 960, upscaleFilter: 'neighbor' as const },
  'square-hd': { renderWidth: 1080, renderHeight: 1080, outputWidth: 1080, outputHeight: 1080, upscaleFilter: 'lanczos' as const },
  '720p': { renderWidth: 1280, renderHeight: 720, outputWidth: 1280, outputHeight: 720, upscaleFilter: 'lanczos' as const },
  '1080p': { renderWidth: 1920, renderHeight: 1080, outputWidth: 1920, outputHeight: 1080, upscaleFilter: 'lanczos' as const },
  'vertical-hd': { renderWidth: 1080, renderHeight: 1920, outputWidth: 1080, outputHeight: 1920, upscaleFilter: 'lanczos' as const },
} as const;

export type CanvasPresetName = keyof typeof CANVAS_PRESETS;

const evenDimSchema = z
  .number()
  .int()
  .min(16)
  .max(3840)
  .refine((v) => v % 2 === 0, { message: 'must be an even integer for H.264 yuv420p compatibility' });

const sceneOrPaletteRef = z.union([z.string().min(1), z.number().int().min(0)]);
const stingerRef = z.union([z.string().min(1), z.number().int().min(0).max(14)]);

const flagsSchema = z
  .strictObject({
    trails: z.boolean().optional(),
    beatPunch: z.boolean().optional(),
    lfoDrift: z.boolean().optional(),
    symmetry: z.enum(['off', '2-way', '4-way']).optional(),
  })
  .optional();

const paramsInputSchema = z.union([
  z.array(z.number().finite()).length(8),
  z.record(z.string().min(1), z.union([z.string().min(1), z.number().finite()])),
]);

const rawParamsSchema = z.array(z.number().int().min(0).max(255)).length(8);

const autoBeatStingersSchema = z
  .strictObject({
    stingers: z.array(stingerRef).min(1),
    threshold: z.number().int().min(1).max(255).optional(),
    holdFrames: z.number().int().min(1).max(30).optional(),
  })
  .optional();

const audioWavSchema = z.strictObject({
  wav: z.string().min(1),
  feluccaMeta: z.string().min(1).optional(),
  bpm: z.number().min(40).max(240).optional(),
  beatsPerBar: z.number().int().min(1).max(16).optional(),
  offsetSec: z.number().min(0).optional(),
  durationSec: z.number().positive().optional(),
  masterGain: z.number().min(0).max(2).optional(),
  fftSmoothing: z.number().min(0).max(0.95).optional(),
  syncDelayMs: z.number().min(0).max(250).optional(),
});

const audioSyntheticSchema = z.strictObject({
  synthetic: z.strictObject({
    pattern: z.enum(['four-on-the-floor', 'breakbeat', 'ambient', 'silence']),
    bpm: z.number().min(40).max(240).optional(),
    beatsPerBar: z.number().int().min(1).max(16).optional(),
    durationSec: z.number().min(0.25).max(300),
  }),
  masterGain: z.number().min(0).max(2).optional(),
  fftSmoothing: z.number().min(0).max(0.95).optional(),
  syncDelayMs: z.number().min(0).max(250).optional(),
});

const canvasSchema = z
  .strictObject({
    preset: z.enum(['fm1', 'fm1-4x', 'square-hd', '720p', '1080p', 'vertical-hd']).optional(),
    width: evenDimSchema.optional(),
    height: evenDimSchema.optional(),
    outputWidth: evenDimSchema.optional(),
    outputHeight: evenDimSchema.optional(),
    upscaleFilter: z.enum(['neighbor', 'lanczos']).optional(),
    fps: z.union([z.literal(24), z.literal(30), z.literal(60)]).optional(),
    seed: z.number().int().min(0).max(0xffffffff).optional(),
  })
  .optional();

const patchSchema = z.strictObject({
  preset: z.string().min(1).optional(),
  scene: sceneOrPaletteRef.optional(),
  palette: sceneOrPaletteRef.optional(),
  params: paramsInputSchema.optional(),
  rawParams: rawParamsSchema.optional(),
  flags: flagsSchema,
  glsl: z.string().min(1).optional(),
  glslFile: z.string().min(1).optional(),
  autoBeatStingers: autoBeatStingersSchema,
});

const hexColor = z.string().regex(/^#(?:[0-9a-fA-F]{6})$/, 'must be a #rrggbb hex colour');
const blendSchema = z.enum(['source-over', 'screen', 'lighter', 'multiply', 'overlay', 'soft-light']);
const spriteIdSchema = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/, 'must be a lowercase id (a-z, 0-9, _ or -)');
const audioSourceSchema = z.union([
  z.literal('beat'),
  z.literal('rms'),
  z.strictObject({ band: z.number().int().min(0).max(15) }),
]);

const vizRectSchema = z.strictObject({
  x: z.number().int().min(0).optional(),
  y: z.number().int().min(0).optional(),
  width: z.number().int().min(2).optional(),
  height: z.number().int().min(2).optional(),
  pixelSize: z.number().int().min(1).max(16).optional(),
  opacity: z.number().min(0).max(1).optional(),
  blend: blendSchema.optional(),
});

const stageSchema = z
  .strictObject({
    background: hexColor.optional(),
    viz: vizRectSchema.optional(),
  })
  .optional();

const spriteReactionSchema = z
  .strictObject({
    on: audioSourceSchema,
    threshold: z.number().int().min(1).max(255).optional(),
    tag: z.string().min(1),
    holdBeats: z.number().positive().optional(),
    holdSec: z.number().positive().optional(),
  })
  .refine((r) => !(r.holdBeats !== undefined && r.holdSec !== undefined), {
    message: 'Reaction cannot specify both "holdBeats" and "holdSec"',
  });

const spriteLightSchema = z.strictObject({
  mode: z.enum(['audio-lamp', 'beat-rim', 'warm-lantern']).optional(),
  glow: z.number().min(0).max(1).optional(),
  color: hexColor.optional(),
});

const spriteSchema = z
  .strictObject({
    id: spriteIdSchema,
    manifest: z.string().min(1).optional(),
    sheet: z.string().min(1).optional(),
    atlas: z.string().min(1).optional(),
    normalSheet: z.string().min(1).optional(),
    tag: z.string().min(1).optional(),
    x: z.number().int().optional(),
    y: z.number().int().optional(),
    scale: z.number().int().min(1).max(32).optional(),
    layer: z.enum(['below', 'above']).optional(),
    opacity: z.number().min(0).max(1).optional(),
    blend: blendSchema.optional(),
    flipX: z.boolean().optional(),
    visible: z.boolean().optional(),
    playback: z.enum(['loop', 'beat', 'step', 'bar', 'hold']).optional(),
    speed: z.number().positive().max(16).optional(),
    reactions: z.array(spriteReactionSchema).max(8).optional(),
    bounce: z
      .strictObject({
        on: audioSourceSchema,
        pixels: z.number().int().min(1).max(64),
      })
      .optional(),
    light: spriteLightSchema.optional(),
  })
  .superRefine((sp, ctx) => {
    const hasManifest = sp.manifest !== undefined;
    const hasFiles = sp.sheet !== undefined || sp.atlas !== undefined;
    if (hasManifest === hasFiles) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Sprite must specify either "manifest" or both "sheet" and "atlas"',
      });
    } else if (!hasManifest && (sp.sheet === undefined || sp.atlas === undefined)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Sprite files need both "sheet" and "atlas"' });
    }
    if (hasManifest && sp.normalSheet !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: '"normalSheet" is read from the manifest; set it only with "sheet" and "atlas"',
      });
    }
  });

const spriteCueSchema = z.strictObject({
  tag: z.string().min(1).optional(),
  visible: z.boolean().optional(),
  x: z.number().int().optional(),
  y: z.number().int().optional(),
  opacity: z.number().min(0).max(1).optional(),
});

const timelineCueSchema = z
  .strictObject({
    atSec: z.number().min(0).optional(),
    bar: z.number().int().min(1).optional(),
    beat: z.number().min(1).optional(),
    preset: z.string().min(1).optional(),
    scene: sceneOrPaletteRef.optional(),
    palette: sceneOrPaletteRef.optional(),
    params: paramsInputSchema.optional(),
    rawParams: rawParamsSchema.optional(),
    tweenSec: z.number().min(0).optional(),
    tweenBeats: z.number().min(0).optional(),
    flags: flagsSchema,
    stingers: z.array(stingerRef).optional(),
    stingerDurationSec: z.number().positive().optional(),
    stingerDurationBeats: z.number().positive().optional(),
    sprites: z.record(spriteIdSchema, spriteCueSchema).optional(),
  })
  .superRefine((cue, ctx) => {
    const hasSec = cue.atSec !== undefined;
    const hasMusical = cue.bar !== undefined || cue.beat !== undefined;
    if (!hasSec && !hasMusical) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Timeline cue must specify either "atSec" or "bar"/"beat"',
      });
    }
    if (hasSec && hasMusical) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Timeline cue cannot specify both "atSec" and "bar"/"beat"',
      });
    }
  });

export const vizardProjectSchema = z.strictObject({
  schema: z.literal('vizard/project@1'),
  title: z.string().min(1).max(120).optional(),
  audio: z.union([audioWavSchema, audioSyntheticSchema]),
  canvas: canvasSchema,
  patch: patchSchema,
  stage: stageSchema,
  sprites: z.array(spriteSchema).max(16).optional(),
  timeline: z.array(timelineCueSchema).optional(),
}).superRefine((proj, ctx) => {
  const ids = new Set<string>();
  (proj.sprites ?? []).forEach((sp, i) => {
    if (ids.has(sp.id)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['sprites', i, 'id'], message: `Duplicate sprite id "${sp.id}"` });
    }
    ids.add(sp.id);
  });
  (proj.timeline ?? []).forEach((cue, i) => {
    for (const id of Object.keys(cue.sprites ?? {})) {
      if (!ids.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['timeline', i, 'sprites', id],
          message: `Timeline cue names unknown sprite "${id}"`,
        });
      }
    }
  });
});

export type VizardProject = z.infer<typeof vizardProjectSchema>;
export type VizardFlags = NonNullable<z.infer<typeof flagsSchema>>;
export type VizardSprite = z.infer<typeof spriteSchema>;
export type VizardSpriteCue = z.infer<typeof spriteCueSchema>;
export type VizardStage = NonNullable<z.infer<typeof stageSchema>>;
export type VizardAudioSource = z.infer<typeof audioSourceSchema>;

export function parseVizardProject(raw: unknown): VizardProject {
  const result = vizardProjectSchema.safeParse(raw);
  if (!result.success) {
    const lines = result.error.issues.map((issue) => {
      const pointer = '/' + issue.path.join('/');
      return `${pointer}: ${issue.message}`;
    });
    throw new VizardError('E_SCHEMA', `Invalid vizard/project@1 document:\n  ${lines.join('\n  ')}`, {
      issues: result.error.issues,
    });
  }
  return result.data;
}
