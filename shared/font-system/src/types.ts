export type FontLoadStatus = 'unloaded' | 'loading' | 'loaded' | 'failed' | 'timed_out' | 'fallback_used';

export const SETTLED_STATUSES: readonly FontLoadStatus[] = ['loaded', 'failed', 'timed_out', 'fallback_used'];

export function isSettled(status: FontLoadStatus): boolean {
  return SETTLED_STATUSES.includes(status);
}

export type FontFaceSource = string | ArrayBuffer | ArrayBufferView;

export interface FontFaceDescriptor {
  family: string;
  source: FontFaceSource;
  descriptors?: FontFaceDescriptors;
}

export interface RegisteredFace {
  family: string;
  status: FontLoadStatus;
}

export interface RegisterFaceResult extends RegisteredFace {
  changed: boolean;
}

export interface FontLoadResult {
  family: string;
  status: FontLoadStatus;
}

export interface FontFaceRequest {
  family: string;
  weight: '400' | '700';
  style: 'normal' | 'italic';
  text?: string;
}

export interface FontFaceLoadResult {
  request: FontFaceRequest;
  status: FontLoadStatus;
}

export interface FontLoadSummary {
  loaded: number;
  failed: number;
  timedOut: number;
  fallbackUsed: number;
  results: FontLoadResult[];
}

export interface FontAssetUrlContext {
  file: string;
  family: string;
  weight: string;
  style: 'normal' | 'italic';
  source: 'bundled-substitute';
}

export type FontAssetUrlResolver = (context: FontAssetUrlContext) => string;

export interface RequiredFace {
  family: string;
  status: FontLoadStatus;
  ready: Promise<FontLoadResult>;
}
