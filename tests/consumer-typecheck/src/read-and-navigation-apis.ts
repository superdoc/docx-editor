import type {
  NavigableAddress,
  SuperDoc,
  SuperDocMeasurementUnit,
  SuperDocViewportMetrics,
  SuperDocZoomState,
} from 'superdoc';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type AssertEqual<A, B> = Equal<A, B> extends true ? true : never;

declare const sd: SuperDoc;

const _htmlReturnOk: AssertEqual<ReturnType<SuperDoc['getHTML']>, unknown[]> = true;
const _htmlValue: unknown[] = sd.getHTML();

const _zoomReturnOk: AssertEqual<ReturnType<SuperDoc['getZoom']>, number> = true;
const _zoomValue: number = sd.getZoom();

const _zoomStateReturnOk: AssertEqual<ReturnType<SuperDoc['getZoomState']>, SuperDocZoomState> = true;
const _zoomState = sd.getZoomState();
const _zoomStateMode: 'manual' | 'fit-width' = _zoomState.mode;
const _zoomStateFit: number | null = _zoomState.fitZoom;
const _fitBounds: { min: number; max: number } = _zoomState.fitWidth;
const _legacyFitMin: number = _zoomState.min;
void [_fitBounds, _legacyFitMin];
void _zoomStateMode;
void _zoomStateFit;

const _viewportMetricsReturnOk: AssertEqual<
  ReturnType<SuperDoc['getViewportMetrics']>,
  SuperDocViewportMetrics | null
> = true;
const _viewportMetrics = sd.getViewportMetrics();
if (_viewportMetrics) {
  const _availableWidth: number = _viewportMetrics.availableWidth;
  const _documentWidth: number = _viewportMetrics.documentWidth;
  const _fitZoom: number = _viewportMetrics.fitZoom;
  void [_availableWidth, _documentWidth, _fitZoom];
}

const _measurementUnitReturnOk: AssertEqual<ReturnType<SuperDoc['getMeasurementUnit']>, SuperDocMeasurementUnit> = true;
const _measurementUnitValue: SuperDocMeasurementUnit = sd.getMeasurementUnit();
void [_measurementUnitReturnOk, _measurementUnitValue];

const _navigateParamsOk: AssertEqual<Parameters<SuperDoc['navigateTo']>, [NavigableAddress]> = true;
const _navigateReturnOk: AssertEqual<ReturnType<SuperDoc['navigateTo']>, Promise<boolean>> = true;

const _scrollParamsOk: AssertEqual<Parameters<SuperDoc['scrollToElement']>, [string]> = true;
const _scrollReturnOk: AssertEqual<ReturnType<SuperDoc['scrollToElement']>, Promise<boolean>> = true;

void [
  _htmlReturnOk,
  _htmlValue,
  _zoomReturnOk,
  _zoomValue,
  _navigateParamsOk,
  _navigateReturnOk,
  _scrollParamsOk,
  _scrollReturnOk,
];

export type _NavigableAddressUsage = NavigableAddress;
