import type { DrawingKind } from './index.js';

export type DrawingSupportLevel = 'supported' | 'fail-closed' | 'deferred';

export type DrawingContractTarget =
  | 'ImageRun'
  | 'ImageBlock'
  | 'ImageDrawing'
  | 'DrawingBlock'
  | 'selected-choice'
  | 'none';

export type DrawingTaxonomyDrawingKind = Extract<DrawingKind, 'vectorShape' | 'shapeGroup' | 'image' | 'chart'>;

export const DRAWING_DIAGNOSTIC_CODES = {
  externalImageDeferred: 'render.media.external-image-deferred',
  missingRelationship: 'render.drawing.missing-relationship',
  missingMediaPart: 'render.media.missing-part',
  unsupportedRelationshipType: 'render.drawing.unsupported-relationship-type',
  unsupportedMime: 'render.media.unsupported-mime',
  imageTooLarge: 'render.media.image-too-large',
  unsafeSvg: 'render.media.unsafe-svg',
  unsupportedFormat: 'render.media.unsupported-format',
  embeddedObjectNotSupported: 'render.embedded-object-not-supported',
  unsupportedObject: 'render.drawing.unsupported-object',
  vmlUnsupported: 'render.drawing.vml-unsupported',
  vmlImageUnsupported: 'render.drawing.vml-image-unsupported',
  unsupportedGeometryCommand: 'render.drawing.unsupported-geometry-command',
  anchorUnsupported: 'render.drawing.anchor-unsupported',
  wrapUnsupported: 'render.drawing.wrap-unsupported',
  altContentNoSupportedChoice: 'render.drawing.altcontent-no-supported-choice',
  groupChildUnsupported: 'render.drawing.group-child-unsupported',
} as const;

export type DrawingDiagnosticCode = (typeof DRAWING_DIAGNOSTIC_CODES)[keyof typeof DRAWING_DIAGNOSTIC_CODES];

export const DRAWING_DIAGNOSTIC_CODE_ALIASES: Readonly<Record<string, DrawingDiagnosticCode>> = {
  'render.media.missing-relationship': DRAWING_DIAGNOSTIC_CODES.missingRelationship,
  'render.media.wrong-relationship-type': DRAWING_DIAGNOSTIC_CODES.unsupportedRelationshipType,
  'render.media.unsupported-target': DRAWING_DIAGNOSTIC_CODES.unsupportedRelationshipType,
  'render.media.invalid-image-size': DRAWING_DIAGNOSTIC_CODES.imageTooLarge,
  'render.media-resolver-unavailable': DRAWING_DIAGNOSTIC_CODES.missingMediaPart,
  'render.chart-not-supported': DRAWING_DIAGNOSTIC_CODES.unsupportedObject,
  'render.textbox.vml-unsupported': DRAWING_DIAGNOSTIC_CODES.vmlUnsupported,
} as const;

export type DrawingFamily =
  | 'inlineBitmap'
  | 'anchoredBitmap'
  | 'imageChildInGroup'
  | 'vectorShape'
  | 'shapeGroup'
  | 'chart'
  | 'alternateContent'
  | 'externalImage'
  | 'missingRelationship'
  | 'missingMediaPart'
  | 'wrongRelationshipType'
  | 'unsupportedMime'
  | 'oversizedMediaPart'
  | 'unsafeSvg'
  | 'metafileOrTiff'
  | 'embeddedObject'
  | 'smartArtOrDiagram'
  | 'vml'
  | 'vmlImageLike'
  | 'unsupportedGeometryCommand'
  | 'unsupportedAnchorFields'
  | 'unsupportedWrapFields'
  | 'alternateContentNoSupportedChoice'
  | 'groupChildUnsupported'
  | 'objectEditing'
  | 'customWrapPolygon'
  | 'chartFidelity'
  | 'vmlFidelity'
  | 'decorativeAccessibilityUi';

export interface DrawingFamilySpec {
  readonly family: DrawingFamily;
  readonly support: DrawingSupportLevel;
  readonly description: string;
  readonly contract: DrawingContractTarget;
  readonly drawingKind?: DrawingTaxonomyDrawingKind;
  readonly diagnostic?: DrawingDiagnosticCode;
}

export const DRAWING_SUPPORT_TAXONOMY: Readonly<Record<DrawingFamily, DrawingFamilySpec>> = {
  inlineBitmap: {
    family: 'inlineBitmap',
    support: 'supported',
    description:
      'wp:inline pic:pic with internal media and browser-safe MIME (PNG/JPEG; WebP/SVG once the host media resolver lands).',
    contract: 'ImageRun',
  },
  anchoredBitmap: {
    family: 'anchoredBitmap',
    support: 'supported',
    description: 'wp:anchor bitmap with anchor/wrap expressible by ImageAnchor/ImageWrap. Never silently inlined.',
    contract: 'ImageBlock',
  },
  imageChildInGroup: {
    family: 'imageChildInGroup',
    support: 'supported',
    description: 'Bitmap child of a supported DrawingML group/drawing wrapper. Supported only when the parent is.',
    contract: 'ImageDrawing',
  },
  vectorShape: {
    family: 'vectorShape',
    support: 'supported',
    description: 'Block/floating DrawingML preset/custom shape with the supported geometry/style subset.',
    contract: 'DrawingBlock',
    drawingKind: 'vectorShape',
  },
  shapeGroup: {
    family: 'shapeGroup',
    support: 'supported',
    description: 'DrawingML group whose rendered children are supported vector/image children.',
    contract: 'DrawingBlock',
    drawingKind: 'shapeGroup',
  },
  chart: {
    family: 'chart',
    support: 'supported',
    description:
      'DrawingML chart projected into a ChartDrawing with parsed cached chart XML data. ' +
      'Complete Word chart fidelity remains deferred to chartFidelity.',
    contract: 'DrawingBlock',
    drawingKind: 'chart',
  },
  alternateContent: {
    family: 'alternateContent',
    support: 'supported',
    description:
      'mc:AlternateContent traversal/select policy. Selected Choice/Fallback maps to its family contract; ' +
      'unselected branches preserved for save/reopen.',
    contract: 'selected-choice',
  },

  externalImage: {
    family: 'externalImage',
    support: 'fail-closed',
    description: 'External image relationship (r:link / TargetMode="External"). Not fetched.',
    contract: 'none',
    diagnostic: DRAWING_DIAGNOSTIC_CODES.externalImageDeferred,
  },
  missingRelationship: {
    family: 'missingRelationship',
    support: 'fail-closed',
    description: 'Drawing references a relationship id absent from the owner part .rels.',
    contract: 'none',
    diagnostic: DRAWING_DIAGNOSTIC_CODES.missingRelationship,
  },
  missingMediaPart: {
    family: 'missingMediaPart',
    support: 'fail-closed',
    description: 'Relationship resolves but the target media part bytes are missing or empty.',
    contract: 'none',
    diagnostic: DRAWING_DIAGNOSTIC_CODES.missingMediaPart,
  },
  wrongRelationshipType: {
    family: 'wrongRelationshipType',
    support: 'fail-closed',
    description: 'Relationship exists but is not an image relationship type.',
    contract: 'none',
    diagnostic: DRAWING_DIAGNOSTIC_CODES.unsupportedRelationshipType,
  },
  unsupportedMime: {
    family: 'unsupportedMime',
    support: 'fail-closed',
    description: 'Media MIME outside the supported allowlist (incl. GIF/BMP/ICO).',
    contract: 'none',
    diagnostic: DRAWING_DIAGNOSTIC_CODES.unsupportedMime,
  },
  oversizedMediaPart: {
    family: 'oversizedMediaPart',
    support: 'fail-closed',
    description: 'Media part exceeds the host byte-size policy before bytes are materialized.',
    contract: 'none',
    diagnostic: DRAWING_DIAGNOSTIC_CODES.imageTooLarge,
  },
  unsafeSvg: {
    family: 'unsafeSvg',
    support: 'fail-closed',
    description: 'SVG content rejected by the SVG safety policy.',
    contract: 'none',
    diagnostic: DRAWING_DIAGNOSTIC_CODES.unsafeSvg,
  },
  metafileOrTiff: {
    family: 'metafileOrTiff',
    support: 'fail-closed',
    description: 'EMF/WMF/TIFF and other non-browser-native formats with no approved conversion path.',
    contract: 'none',
    diagnostic: DRAWING_DIAGNOSTIC_CODES.unsupportedFormat,
  },
  embeddedObject: {
    family: 'embeddedObject',
    support: 'fail-closed',
    description: 'OLE / ActiveX / embedded package object.',
    contract: 'none',
    diagnostic: DRAWING_DIAGNOSTIC_CODES.embeddedObjectNotSupported,
  },
  smartArtOrDiagram: {
    family: 'smartArtOrDiagram',
    support: 'fail-closed',
    description: 'SmartArt / diagram / unknown external graphic-data object.',
    contract: 'none',
    diagnostic: DRAWING_DIAGNOSTIC_CODES.unsupportedObject,
  },
  vml: {
    family: 'vml',
    support: 'fail-closed',
    description: 'VML structure outside any supported image-like subset (default fail-closed policy).',
    contract: 'none',
    diagnostic: DRAWING_DIAGNOSTIC_CODES.vmlUnsupported,
  },
  vmlImageLike: {
    family: 'vmlImageLike',
    support: 'fail-closed',
    description:
      'Simple VML image references (v:imagedata) / watermark image metadata. Fail-closed unless a later ' +
      'change promotes a named subset with deterministic fixtures and exact oracles.',
    contract: 'none',
    diagnostic: DRAWING_DIAGNOSTIC_CODES.vmlImageUnsupported,
  },
  unsupportedGeometryCommand: {
    family: 'unsupportedGeometryCommand',
    support: 'fail-closed',
    description: 'Custom geometry command the extractor does not implement, e.g. arcTo.',
    contract: 'none',
    diagnostic: DRAWING_DIAGNOSTIC_CODES.unsupportedGeometryCommand,
  },
  unsupportedAnchorFields: {
    family: 'unsupportedAnchorFields',
    support: 'fail-closed',
    description: 'Anchor fields required for honest placement are unsupported (char-relative, alignment modes, etc.).',
    contract: 'none',
    diagnostic: DRAWING_DIAGNOSTIC_CODES.anchorUnsupported,
  },
  unsupportedWrapFields: {
    family: 'unsupportedWrapFields',
    support: 'fail-closed',
    description: 'Wrap fields required for honest placement are unsupported (arbitrary wrap polygons, etc.).',
    contract: 'none',
    diagnostic: DRAWING_DIAGNOSTIC_CODES.wrapUnsupported,
  },
  alternateContentNoSupportedChoice: {
    family: 'alternateContentNoSupportedChoice',
    support: 'fail-closed',
    description: 'mc:AlternateContent with no supported choice and no usable fallback.',
    contract: 'none',
    diagnostic: DRAWING_DIAGNOSTIC_CODES.altContentNoSupportedChoice,
  },
  groupChildUnsupported: {
    family: 'groupChildUnsupported',
    support: 'fail-closed',
    description: 'Unsupported child inside an otherwise-supported group. Supported siblings are not dropped.',
    contract: 'none',
    diagnostic: DRAWING_DIAGNOSTIC_CODES.groupChildUnsupported,
  },

  objectEditing: {
    family: 'objectEditing',
    support: 'deferred',
    description: 'Editing/mutation of anchored/vector objects.',
    contract: 'none',
  },
  customWrapPolygon: {
    family: 'customWrapPolygon',
    support: 'deferred',
    description: 'Full Word-compatible text wrapping for arbitrary custom wrap polygons.',
    contract: 'none',
  },
  chartFidelity: {
    family: 'chartFidelity',
    support: 'deferred',
    description: 'Complete chart fidelity (a dedicated chart effort owns the parsed subset).',
    contract: 'none',
  },
  vmlFidelity: {
    family: 'vmlFidelity',
    support: 'deferred',
    description: 'Complete VML fidelity.',
    contract: 'none',
  },
  decorativeAccessibilityUi: {
    family: 'decorativeAccessibilityUi',
    support: 'deferred',
    description: 'Full accessibility UI for decorative image semantics beyond preserving source data.',
    contract: 'none',
  },
} as const;

export const DRAWING_FAMILIES = Object.keys(DRAWING_SUPPORT_TAXONOMY) as readonly DrawingFamily[];

export function getDrawingFamilySpec(family: DrawingFamily): DrawingFamilySpec {
  return DRAWING_SUPPORT_TAXONOMY[family];
}

export function isSupportedDrawingFamily(family: DrawingFamily): boolean {
  return DRAWING_SUPPORT_TAXONOMY[family].support === 'supported';
}

export function canonicalDrawingDiagnosticCode(code: string): DrawingDiagnosticCode | null {
  const canonical = (Object.values(DRAWING_DIAGNOSTIC_CODES) as string[]).includes(code);
  if (canonical) return code as DrawingDiagnosticCode;
  return DRAWING_DIAGNOSTIC_CODE_ALIASES[code] ?? null;
}
