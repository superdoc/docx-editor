import { describe, expect, it } from 'bun:test';
import { formatUiMessage } from '../../shared/common/helpers/format-ui-message.ts';
import {
  formatTrackedChangeLabel,
  formatTrackedChangeListLabel,
  isTrackedChangeLabelMessage,
  trackedChangeLabel,
  trackedChangeLabelMessagesEqual,
  trackedChangeLabelQuotesDocument,
  translateTrackedChangeLabel,
  type TrackedChangeLabelLookup,
} from '../../packages/layout-engine/contracts/src/tracked-change-labels.js';

const PORTUGUESE: Readonly<Record<string, string>> = {
  'trackChanges.addedRow': 'Linha inserida',
  'trackChanges.movedUp': 'Movido para cima',
  'trackChanges.movedWithText': '{move}: {text}',
  'trackChanges.changedListStyleFromTo': 'Estilo da lista alterado: {from} → {to}',
  'trackChanges.listStyleNumbers': 'números',
  'trackChanges.listStyleBullets': 'marcadores',
  'trackChanges.spaceBefore': 'Espaço antes: {value}',
  'trackChanges.pointsValue': '{value} pt',
  'trackChanges.addedItemsToList':
    '{count, plural, one {# item adicionado a uma lista} other {# itens adicionados a uma lista}}',
};

const portuguese: TrackedChangeLabelLookup = (key, params) => {
  const template = PORTUGUESE[key];
  return template === undefined ? undefined : formatUiMessage(template, params, 'pt-BR');
};

describe('tracked-change labels', () => {
  it('formats English from the code without a lookup', () => {
    expect(formatTrackedChangeLabel(trackedChangeLabel('addedRow'))).toBe('Added row');
    expect(formatTrackedChangeLabel(trackedChangeLabel('addedItemsToList', { count: 3 }))).toBe(
      'Added 3 items to a list',
    );
    expect(formatTrackedChangeLabel(trackedChangeLabel('addedItemsToList', { count: 1 }))).toBe(
      'Added 1 item to a list',
    );
  });

  it('formats through the lookup, translating nested labels but never document excerpts', () => {
    const moved = trackedChangeLabel('movedWithText', {
      move: trackedChangeLabel('movedUp'),
      text: { excerpt: 'Added row' },
    });
    expect(formatTrackedChangeLabel(moved)).toBe('Moved up: Added row');
    expect(formatTrackedChangeLabel(moved, portuguese)).toBe('Movido para cima: Added row');
    const style = trackedChangeLabel('changedListStyleFromTo', {
      from: trackedChangeLabel('listStyleNumbers'),
      to: trackedChangeLabel('listStyleBullets'),
    });
    expect(formatTrackedChangeLabel(style, portuguese)).toBe('Estilo da lista alterado: números → marcadores');
    expect(formatTrackedChangeLabel(trackedChangeLabel('addedItemsToList', { count: 2 }), portuguese)).toBe(
      '2 itens adicionados a uma lista',
    );
  });

  it('falls back to English for a code the lookup lacks', () => {
    expect(formatTrackedChangeLabel(trackedChangeLabel('deletedCell'), portuguese)).toBe('Deleted cell');
  });

  it('translates only through the lookup, leaving misses to the caller', () => {
    expect(translateTrackedChangeLabel(trackedChangeLabel('addedRow'), portuguese)).toBe('Linha inserida');
    expect(translateTrackedChangeLabel(trackedChangeLabel('deletedCell'), portuguese)).toBeUndefined();
  });

  it('formats list labels in English from the list table alone', () => {
    expect(formatTrackedChangeListLabel(trackedChangeLabel('addedItemsToList', { count: 2 }))).toBe(
      'Added 2 items to a list',
    );
    expect(formatTrackedChangeListLabel(trackedChangeLabel('addedRow'))).toBe('addedRow');
  });

  it('reports labels that quote document text', () => {
    expect(trackedChangeLabelQuotesDocument(trackedChangeLabel('addedRow'))).toBe(false);
    expect(
      trackedChangeLabelQuotesDocument(
        trackedChangeLabel('movedWithText', { move: trackedChangeLabel('moved'), text: { excerpt: 'x' } }),
      ),
    ).toBe(true);
  });

  it('formats a measured number with the formatter and keeps the English string without one', () => {
    const spaceBefore = trackedChangeLabel(
      'spaceBefore',
      { value: '0.5 pt' },
      { value: { code: 'pointsValue', value: 0.5 } },
    );
    const decimalComma = (value: number) => String(value).replace('.', ',');
    expect(formatTrackedChangeLabel(spaceBefore)).toBe('Space before: 0.5 pt');
    expect(formatTrackedChangeLabel(spaceBefore, undefined, decimalComma)).toBe('Space before: 0,5 pt');
    expect(translateTrackedChangeLabel(spaceBefore, portuguese)).toBe('Espaço antes: 0.5 pt');
    expect(translateTrackedChangeLabel(spaceBefore, portuguese, decimalComma)).toBe('Espaço antes: 0,5 pt');
    const unknownUnit = trackedChangeLabel(
      'spaceBefore',
      { value: '0.5 pt' },
      { value: { code: 'inchesValue', value: 0.5 } },
    );
    expect(translateTrackedChangeLabel(unknownUnit, portuguese, decimalComma)).toBe('Espaço antes: 0.5 pt');
  });

  it('accepts only well-formed messages', () => {
    expect(
      isTrackedChangeLabelMessage({
        code: 'spaceBefore',
        params: { value: '0.5 pt' },
        numbers: { value: { code: 'pointsValue', value: 0.5 } },
      }),
    ).toBe(true);
    expect(
      isTrackedChangeLabelMessage({ code: 'spaceBefore', numbers: { value: { code: 'pointsValue', value: NaN } } }),
    ).toBe(false);
    expect(isTrackedChangeLabelMessage({ code: 'spaceBefore', numbers: { value: '0.5' } })).toBe(false);
    expect(isTrackedChangeLabelMessage({ code: 'addedRow' })).toBe(true);
    expect(isTrackedChangeLabelMessage({ code: 'restartedNumberingAt', params: { start: 3 } })).toBe(true);
    expect(isTrackedChangeLabelMessage({ code: '' })).toBe(false);
    expect(isTrackedChangeLabelMessage({ code: 'addedRow', params: { n: null } })).toBe(false);
    expect(isTrackedChangeLabelMessage('addedRow')).toBe(false);
  });

  it('compares messages by value', () => {
    const make = () =>
      trackedChangeLabel('movedWithText', { move: trackedChangeLabel('moved'), text: { excerpt: 'a' } });
    expect(trackedChangeLabelMessagesEqual(make(), make())).toBe(true);
    expect(
      trackedChangeLabelMessagesEqual(
        make(),
        trackedChangeLabel('movedWithText', { move: trackedChangeLabel('moved'), text: { excerpt: 'b' } }),
      ),
    ).toBe(false);
    const measured = (value: number) =>
      trackedChangeLabel('spaceBefore', { value: '0.5 pt' }, { value: { code: 'pointsValue', value } });
    expect(trackedChangeLabelMessagesEqual(measured(0.5), measured(0.5))).toBe(true);
    expect(trackedChangeLabelMessagesEqual(measured(0.5), measured(0.75))).toBe(false);
    expect(trackedChangeLabelMessagesEqual(measured(0.5), trackedChangeLabel('spaceBefore', { value: '0.5 pt' }))).toBe(
      false,
    );
    expect(trackedChangeLabelMessagesEqual(null, null)).toBe(true);
    expect(trackedChangeLabelMessagesEqual(make(), null)).toBe(false);
  });
});
