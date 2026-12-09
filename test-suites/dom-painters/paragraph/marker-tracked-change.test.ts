import '../setup-dom.ts';
import { describe, expect, it } from 'bun:test';
import { applyMarkerTrackedChange } from '../../../packages/layout-engine/painters/dom/src/paragraph/marker-tracked-change.js';

const markerEl = (): HTMLElement => document.implementation.createHTMLDocument('marker').createElement('span');

describe('applyMarkerTrackedChange story-key stamping', () => {
  it('stamps the projected story key on the marker glyph', () => {
    const el = markerEl();
    applyMarkerTrackedChange(el, { id: 'tc-m1', kind: 'insert', storyKey: 'hf:rId8' });
    expect(el.dataset.trackChangeId).toBe('tc-m1');
    expect(el.dataset.storyKey).toBe('hf:rId8');
  });

  it('omits data-story-key when the owning story is unknown (IT-1250)', () => {
    const el = markerEl();
    applyMarkerTrackedChange(el, { id: 'tc-m2', kind: 'delete' });
    expect(el.dataset.trackChangeId).toBe('tc-m2');
    expect(el.dataset.storyKey).toBeUndefined();
  });
});
