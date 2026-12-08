import type { SourceAnchor } from './index.js';
import type { LayoutBlockRef, LayoutFragmentId, LayoutSourceIdentity, LayoutStoryLocator } from './layout-identity.js';

export const LAYOUT_SEGMENT_GEOMETRY_SCHEMA = 'layout-segment-geometry/1';

export type NeutralTextDirection = 'ltr' | 'rtl';

export type NeutralSegmentGeometry = {
  segmentIndex: number;
  runIndex: number;
  fromChar: number;
  toChar: number;
  x: number;
  width: number;
};

export type NeutralLineGeometryFlags = {
  justified?: boolean;
  tabAligned?: boolean;
};

export type NeutralLineGeometry = {
  lineIndex: number;
  top: number;
  baseline: number;
  ascent: number;
  descent: number;
  lineHeight: number;
  contentLeft: number;
  contentWidth: number;
  direction: NeutralTextDirection;
  flags?: NeutralLineGeometryFlags;
  segments: NeutralSegmentGeometry[];
};

export type NeutralGeometryDiagnostic =
  | { code: 'unsupported-fragment-kind'; fragmentKind: string }
  | { code: 'unsupported-direction'; direction: NeutralTextDirection }
  | { code: 'unsupported-vertical-direction'; writingMode: string }
  | { code: 'unsupported-complex-bidi' }
  | { code: 'approximate-justify' }
  | { code: 'missing-measure' }
  | { code: 'remeasured-lines' };

export type NeutralFragmentGeometry = {
  schema: typeof LAYOUT_SEGMENT_GEOMETRY_SCHEMA;
  identity: LayoutSourceIdentity;
  story: LayoutStoryLocator;
  blockRef: LayoutBlockRef;
  fragmentId: LayoutFragmentId;
  sourceAnchor?: SourceAnchor;
  pageIndex: number;
  fragmentKind: string;
  bounds: { x: number; y: number; width: number; height: number };
  lines: NeutralLineGeometry[];
  diagnostics?: NeutralGeometryDiagnostic[];
};

export type NeutralSegmentGeometryReadback = {
  schema: typeof LAYOUT_SEGMENT_GEOMETRY_SCHEMA;
  layoutRevision: number;
  fragments: NeutralFragmentGeometry[];
  diagnostics?: NeutralGeometryDiagnostic[];
};
