import type { SuperDoc, SuperDocMeasurementUnit } from 'superdoc';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type AssertEqual<A, B> = Equal<A, B> extends true ? true : never;

declare const sd: SuperDoc;

const _setMeasurementUnitParamsOk: AssertEqual<
  Parameters<SuperDoc['setMeasurementUnit']>,
  [unit: SuperDocMeasurementUnit]
> = true;
const _setMeasurementUnitReturnOk: AssertEqual<ReturnType<SuperDoc['setMeasurementUnit']>, void> = true;
sd.setMeasurementUnit('cm');
sd.setMeasurementUnit('in');
// @ts-expect-error measurement unit is a closed union; only 'in' / 'cm'.
sd.setMeasurementUnit('furlongs');

const _setZoomParamsOk: AssertEqual<Parameters<SuperDoc['setZoom']>, [percent: number]> = true;
const _setZoomReturnOk: AssertEqual<ReturnType<SuperDoc['setZoom']>, void> = true;
sd.setZoom(150);

const _setZoomModeParamsOk: AssertEqual<Parameters<SuperDoc['setZoomMode']>, [mode: 'manual' | 'fit-width']> = true;
const _setZoomModeReturnOk: AssertEqual<ReturnType<SuperDoc['setZoomMode']>, void> = true;
sd.setZoomMode('fit-width');
sd.setZoomMode('manual');
// @ts-expect-error zoom mode is a closed union; only manual/fit-width.
sd.setZoomMode('fit-page');

const _setHighContrastParamsOk: AssertEqual<
  Parameters<SuperDoc['setHighContrastMode']>,
  [isHighContrast: boolean]
> = true;
const _setHighContrastReturnOk: AssertEqual<ReturnType<SuperDoc['setHighContrastMode']>, void> = true;
sd.setHighContrastMode(true);

const _setShowBookmarksParamsOk: AssertEqual<Parameters<SuperDoc['setShowBookmarks']>, [show?: boolean]> = true;
const _setShowBookmarksReturnOk: AssertEqual<ReturnType<SuperDoc['setShowBookmarks']>, void> = true;
sd.setShowBookmarks(true);
sd.setShowBookmarks();

const _setShowFormattingMarksParamsOk: AssertEqual<
  Parameters<SuperDoc['setShowFormattingMarks']>,
  [show?: boolean]
> = true;
const _setShowFormattingMarksReturnOk: AssertEqual<ReturnType<SuperDoc['setShowFormattingMarks']>, void> = true;
sd.setShowFormattingMarks(true);

const _setDisableContextMenuParamsOk: AssertEqual<
  Parameters<SuperDoc['setDisableContextMenu']>,
  [disabled?: boolean]
> = true;
const _setDisableContextMenuReturnOk: AssertEqual<ReturnType<SuperDoc['setDisableContextMenu']>, void> = true;
sd.setDisableContextMenu(true);

const _setTrackedChangesParamsOk: AssertEqual<
  Parameters<SuperDoc['setTrackedChangesPreferences']>,
  [preferences?: { mode?: 'review' | 'original' | 'final' | 'off'; enabled?: boolean }]
> = true;
const _setTrackedChangesReturnOk: AssertEqual<ReturnType<SuperDoc['setTrackedChangesPreferences']>, void> = true;
sd.setTrackedChangesPreferences({ mode: 'review', enabled: true });

const _toggleFormattingMarksReturnOk: AssertEqual<ReturnType<SuperDoc['toggleFormattingMarks']>, void> = true;

const _toggleRulerReturnOk: AssertEqual<ReturnType<SuperDoc['toggleRuler']>, void> = true;

const _focusParamsOk: AssertEqual<
  Parameters<SuperDoc['focus']>,
  [options?: { readonly preventScroll?: boolean; readonly restoreSelection?: boolean }]
> = true;
const _focusReturnOk: AssertEqual<ReturnType<SuperDoc['focus']>, void> = true;
sd.focus({ preventScroll: true });
sd.focus({ restoreSelection: false });
sd.focus();

const _destroyReturnOk: AssertEqual<ReturnType<SuperDoc['destroy']>, void> = true;

const _elementOk: AssertEqual<SuperDoc['element'], Element | null> = true;

const _requiredNumberOfEditorsOk: AssertEqual<SuperDoc['requiredNumberOfEditors'], number> = true;

void [
  _setMeasurementUnitParamsOk,
  _setMeasurementUnitReturnOk,
  _setZoomParamsOk,
  _setZoomReturnOk,
  _setHighContrastParamsOk,
  _setHighContrastReturnOk,
  _setShowBookmarksParamsOk,
  _setShowBookmarksReturnOk,
  _setShowFormattingMarksParamsOk,
  _setShowFormattingMarksReturnOk,
  _setDisableContextMenuParamsOk,
  _setDisableContextMenuReturnOk,
  _setTrackedChangesParamsOk,
  _setTrackedChangesReturnOk,
  _toggleFormattingMarksReturnOk,
  _toggleRulerReturnOk,
  _focusParamsOk,
  _focusReturnOk,
  _destroyReturnOk,
  _elementOk,
  _requiredNumberOfEditorsOk,
];
