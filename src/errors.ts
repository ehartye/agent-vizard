// SPDX-License-Identifier: MPL-2.0

export type VizardErrorCode =
  | 'E_SCHEMA'
  | 'E_NOT_FOUND'
  | 'E_WAV_FORMAT'
  | 'E_RENDER'
  | 'E_FFMPEG'
  | 'E_BROWSER'
  | 'E_CONFLICT'
  | 'E_ARGS'
  | 'E_SPRITE';

export class VizardError extends Error {
  readonly code: VizardErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: VizardErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'VizardError';
    this.code = code;
    this.details = details;
  }
}
