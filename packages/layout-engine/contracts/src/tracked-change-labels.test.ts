import { describe, expect, it } from 'vite-plus/test';
import { formatUiMessage } from '@superdoc/common/helpers/format-ui-message';
import {
  formatTrackedChangeLabel,
  formatTrackedChangeListLabel,
  isTrackedChangeLabelMessage,
  trackedChangeLabel,
  trackedChangeLabelMessagesEqual,
  trackedChangeLabelQuotesDocument,
  translateTrackedChangeLabel,
  type TrackedChangeLabelLookup,
} from './tracked-change-labels.js';

const PORTUGUESE: Readonly<Record<string, string>> = {
  'trackChanges.addedRow': 'Linha inserida',
  'trackChanges.movedUp': 'Movido para cima',
  'trackChanges.movedWithText': '{move}: {text}',
  'trackChanges.changedListStyleFromTo': 'Estilo da lista alterado: {from} → {to}',
  'trackChanges.listStyleNumbers': 'números',
  'trackChanges.listStyleBullets': 'marcadores',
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

  it('accepts only well-formed messages', () => {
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
    expect(trackedChangeLabelMessagesEqual(null, null)).toBe(true);
    expect(trackedChangeLabelMessagesEqual(make(), null)).toBe(false);
  });
});
