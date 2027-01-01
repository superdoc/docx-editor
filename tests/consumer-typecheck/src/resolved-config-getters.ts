import type { SuperDoc, SurfaceFloatingPlacement, SurfaceResolver } from 'superdoc';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type AssertEqual<A, B> = Equal<A, B> extends true ? true : never;

declare const sd: SuperDoc;

const _uiConfigOk: SuperDoc['uiConfig'] = sd.uiConfig;
const _uiEnabledOk: AssertEqual<typeof sd.uiConfig.enabled, boolean> = true;
const _uiToolbarEnabledOk: AssertEqual<typeof sd.uiConfig.toolbar.enabled, boolean> = true;
const _uiCommentsEnabledOk: AssertEqual<typeof sd.uiConfig.comments.enabled, boolean> = true;
const _uiCommentsHighlightsOk: AssertEqual<typeof sd.uiConfig.comments.highlights, boolean> = true;

const _uiRulerSuppressedOk: AssertEqual<typeof sd.uiConfig.ruler.suppressed, boolean> = true;
const _uiLinkPopoverSuppressedOk: AssertEqual<typeof sd.uiConfig.linkPopover.suppressed, boolean> = true;

const _interactionConfigOk: SuperDoc['interactionConfig'] = sd.interactionConfig;
const _commentLevelOk: AssertEqual<typeof sd.interactionConfig.comments.level, 'read' | 'write' | 'resolve'> = true;
const _readOnlyOk: AssertEqual<typeof sd.interactionConfig.comments.readOnly, boolean> = true;
const _allowResolveOk: AssertEqual<typeof sd.interactionConfig.comments.allowResolve, boolean> = true;
const _allowDecisionsOk: AssertEqual<typeof sd.interactionConfig.trackedChanges.allowDecisions, boolean> = true;

const _surfacesConfigOk: SuperDoc['surfacesConfig'] = sd.surfacesConfig;
const _resolverOk: AssertEqual<typeof sd.surfacesConfig.resolver, SurfaceResolver | null> = true;
const _dialogCloseOnEscapeOk: AssertEqual<typeof sd.surfacesConfig.dialog.closeOnEscape, boolean | undefined> = true;
const _floatingPlacementOk: AssertEqual<
  typeof sd.surfacesConfig.floating.placement,
  SurfaceFloatingPlacement | undefined
> = true;

void [
  _uiConfigOk,
  _uiEnabledOk,
  _uiToolbarEnabledOk,
  _uiCommentsEnabledOk,
  _uiCommentsHighlightsOk,
  _uiRulerSuppressedOk,
  _uiLinkPopoverSuppressedOk,
  _interactionConfigOk,
  _commentLevelOk,
  _readOnlyOk,
  _allowResolveOk,
  _allowDecisionsOk,
  _surfacesConfigOk,
  _resolverOk,
  _dialogCloseOnEscapeOk,
  _floatingPlacementOk,
];
