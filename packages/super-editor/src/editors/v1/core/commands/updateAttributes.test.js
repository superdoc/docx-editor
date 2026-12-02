// @ts-check
import { describe, it, expect, afterEach, vi } from 'vitest';
import { Schema, DOMParser as PMDOMParser } from 'prosemirror-model';
import { EditorState, TextSelection } from 'prosemirror-state';
import { updateAttributes } from './updateAttributes.js';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    text: { group: 'inline' },
    paragraph: {
      content: 'inline*',
      group: 'block',
      attrs: {
        level: { default: 1 },
        nested: { default: {} },
      },
      toDOM: (node) => ['p', node.attrs, 0],
      parseDOM: [
        {
          tag: 'p',
          getAttrs: (dom) => ({
            level: Number(dom.getAttribute('data-level')) || 1,
            nested: JSON.parse(dom.getAttribute('data-nested') || '{}'),
          }),
        },
      ],
    },
  },
  marks: {
    strong: {
      attrs: {
        color: { default: null },
        nested: { default: {} },
      },
      toDOM: (mark) => ['strong', { 'data-color': mark.attrs.color }],
      parseDOM: [{ tag: 'strong' }],
    },
  },
});

const createState = (doc) => {
  const selection = TextSelection.create(doc, 1, doc.content.size - 1);
  return EditorState.create({ doc, selection });
};

describe('updateAttributes', () => {
  it('merges nested attributes on a node using dot notation', () => {
    const paragraph = schema.nodes.paragraph.create({ level: 1, nested: { existing: true } }, schema.text('Hello'));
    const doc = schema.nodes.doc.create({}, paragraph);
    let state = createState(doc);
    let appliedTr = null;

    const command = updateAttributes('paragraph', { level: 2, 'nested.deep': 'value' });
    const dispatched = command({
      state,
      tr: state.tr,
      dispatch: (tr) => {
        appliedTr = tr;
        state = state.apply(tr);
      },
    });

    expect(dispatched).toBe(true);
    expect(appliedTr).not.toBeNull();
    const updatedParagraph = state.doc.firstChild;
    expect(updatedParagraph.attrs.level).toBe(2);
    expect(updatedParagraph.attrs.nested).toEqual({ existing: true, deep: 'value' });
  });

  it('updates mark attributes within the selection', () => {
    const strong = schema.marks.strong.create({ color: 'red', nested: { foo: 'bar' } });
    const paragraph = schema.nodes.paragraph.create({}, schema.text('Bold', [strong]));
    const doc = schema.nodes.doc.create({}, paragraph);
    let state = createState(doc);
    let appliedTr = null;

    const command = updateAttributes('strong', { color: 'blue', 'nested.deep': 3 });
    const dispatched = command({
      state,
      tr: state.tr,
      dispatch: (tr) => {
        appliedTr = tr;
        state = state.apply(tr);
      },
    });

    expect(dispatched).toBe(true);
    expect(appliedTr).not.toBeNull();
    const textNode = state.doc.firstChild.firstChild;
    const updatedMark = textNode.marks.find((m) => m.type === schema.marks.strong);
    expect(updatedMark).toBeTruthy();
    expect(updatedMark.attrs.color).toBe('blue');
    expect(updatedMark.attrs.nested).toEqual({ foo: 'bar', deep: 3 });
  });

  it('returns false if the schema type does not exist', () => {
    const paragraph = schema.nodes.paragraph.create({}, schema.text('Hello'));
    const doc = schema.nodes.doc.create({}, paragraph);
    const state = createState(doc);

    const command = updateAttributes('does_not_exist', { foo: 'bar' });
    const result = command({ state, tr: state.tr, dispatch: () => {} });

    expect(result).toBe(false);
  });

  describe('unsafe attribute keys', () => {
    afterEach(() => {
      delete Object.prototype['polluted'];
    });

    const applyUpdate = (doc, typeName, attrs) => {
      let state = createState(doc);
      const command = updateAttributes(typeName, attrs);
      const dispatched = command({
        state,
        tr: state.tr,
        dispatch: (tr) => {
          state = state.apply(tr);
        },
      });
      expect(dispatched).toBe(true);
      return state.doc;
    };

    const updateParagraph = (attrs) => {
      const paragraph = schema.nodes.paragraph.create({ level: 1, nested: { existing: true } }, schema.text('Hello'));
      return applyUpdate(schema.nodes.doc.create({}, paragraph), 'paragraph', attrs).firstChild;
    };

    const updateStrongMark = (attrs) => {
      const strong = schema.marks.strong.create({ color: 'red', nested: { foo: 'bar' } });
      const paragraph = schema.nodes.paragraph.create({}, schema.text('Bold', [strong]));
      const doc = applyUpdate(schema.nodes.doc.create({}, paragraph), 'strong', attrs);
      return doc.firstChild.firstChild.marks.find((m) => m.type === schema.marks.strong);
    };

    const expectPrototypeUntouched = () => {
      expect(Object.prototype.hasOwnProperty('polluted')).toBe(false);
      expect(/** @type {any} */ ({}).polluted).toBeUndefined();
    };

    it.each([
      '__proto__.polluted',
      'nested.__proto__.polluted',
      'constructor.prototype.polluted',
      'nested.constructor.prototype.polluted',
    ])('ignores %s on nodes and still merges safe dotted keys', (unsafeKey) => {
      const updated = updateParagraph({ [unsafeKey]: true, level: 2, 'nested.deep': 'value' });

      expectPrototypeUntouched();
      expect(updated.attrs.level).toBe(2);
      expect(updated.attrs.nested).toEqual({ existing: true, deep: 'value' });
    });

    it('ignores __proto__ dot paths on marks', () => {
      const updatedMark = updateStrongMark({ '__proto__.polluted': true, color: 'blue', 'nested.deep': 3 });

      expectPrototypeUntouched();
      expect(updatedMark?.attrs.color).toBe('blue');
      expect(updatedMark?.attrs.nested).toEqual({ foo: 'bar', deep: 3 });
    });

    it('ignores a plain __proto__ key so later dotted keys cannot write through it', () => {
      const injected = { shared: {} };
      const updated = updateParagraph({ ['__proto__']: injected, 'shared.value': 1, 'nested.deep': 'value' });

      expectPrototypeUntouched();
      expect(injected).toEqual({ shared: {} });
      expect(updated.attrs.nested).toEqual({ existing: true, deep: 'value' });
    });

    it('only descends into own properties', () => {
      const inherited = { inner: {} };
      const updated = updateParagraph({ nested: Object.create(inherited), 'nested.inner.value': 1 });

      expect(inherited).toEqual({ inner: {} });
      expect(updated.attrs.nested.inner).toEqual({ value: 1 });
    });

    it('ignores plain constructor and prototype keys', () => {
      const paragraph = schema.nodes.paragraph.create({ level: 1, nested: { existing: true } }, schema.text('Hello'));
      const state = createState(schema.nodes.doc.create({}, paragraph));
      const tr = state.tr;
      const setNodeMarkup = vi.spyOn(tr, 'setNodeMarkup');

      const command = updateAttributes('paragraph', {
        constructor: { polluted: true },
        prototype: { polluted: true },
        level: 3,
      });
      expect(command({ state, tr, dispatch: () => {} })).toBe(true);

      expectPrototypeUntouched();
      expect(setNodeMarkup).toHaveBeenCalledTimes(1);
      const markupAttrs = setNodeMarkup.mock.calls[0][2];
      expect(Object.hasOwn(markupAttrs, 'constructor')).toBe(false);
      expect(Object.hasOwn(markupAttrs, 'prototype')).toBe(false);
      expect(markupAttrs).toEqual({ level: 3, nested: { existing: true } });
    });
  });
});
