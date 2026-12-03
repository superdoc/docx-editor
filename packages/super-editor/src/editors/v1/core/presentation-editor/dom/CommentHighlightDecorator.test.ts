import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CommentHighlightDecorator } from './CommentHighlightDecorator.js';

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function createContainer(): HTMLDivElement {
  return document.createElement('div');
}

/**
 * Creates a comment-highlighted span with the given metadata.
 * Replicates the attributes the painter stamps on text runs.
 */
function commentSpan(opts: {
  commentIds: string[];
  internalIds?: string[];
  importedIds?: Array<{ importedId: string; commentId: string }>;
  text?: string;
}): HTMLSpanElement {
  const el = document.createElement('span');
  el.classList.add('superdoc-comment-highlight');
  el.dataset.commentIds = opts.commentIds.join(',');
  if (opts.internalIds && opts.internalIds.length > 0) {
    el.dataset.commentInternal = 'true';
    el.dataset.commentInternalIds = opts.internalIds.join(',');
  }
  if (opts.importedIds && opts.importedIds.length > 0) {
    el.dataset.commentImportedIds = opts.importedIds.map((e) => `${e.importedId}=${e.commentId}`).join(',');
  }
  el.textContent = opts.text ?? 'text';
  return el;
}

/** Creates a tracked-change element with the given ID. */
function trackChangeSpan(id: string): HTMLSpanElement {
  const el = document.createElement('span');
  el.dataset.trackChangeId = id;
  el.textContent = 'tracked';
  return el;
}

function setActiveCommentAndApply(decorator: CommentHighlightDecorator, commentId: string | null): void {
  decorator.setActiveComment(commentId);
  decorator.apply();
}

/**
 * Simulates an engine that rejects CSS custom property expressions in inline
 * styles (for example jsdom), so the decorator's plain-color fallback runs.
 * Replaces the element's style with a stand-in holding the two properties the
 * decorator writes.
 */
function rejectCssVariables(el: HTMLElement): () => void {
  const values = { backgroundColor: '', boxShadow: '' };
  const style = {} as Record<keyof typeof values, string>;
  for (const property of Object.keys(values) as Array<keyof typeof values>) {
    Object.defineProperty(style, property, {
      get: () => values[property],
      set: (nextValue: string) => {
        values[property] = nextValue.includes('var(') ? '' : nextValue;
      },
    });
  }
  Object.defineProperty(el, 'style', { configurable: true, value: style });

  return () => {
    Reflect.deleteProperty(el, 'style');
  };
}

// The values a browser keeps: each color is a CSS variable with its plain fallback.
const highlight = (name: string, fallback: string) => `var(--sd-comments-highlight-${name}, ${fallback})`;
const EXT = highlight('external', '#B1124B40');
const EXT_ACTIVE = highlight('external-active', '#B1124B66');
const EXT_FADED = highlight('external-faded', '#B1124B20');
const INT = highlight('internal', '#07838340');
const INT_ACTIVE = highlight('internal-active', '#07838366');
const INT_FADED = highlight('internal-faded', '#07838320');
const EXT_NESTED_BDR = highlight('external-nested-border', '#B1124B99');
const INT_NESTED_BDR = highlight('internal-nested-border', '#07838399');

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('CommentHighlightDecorator', () => {
  let container: HTMLDivElement;
  let decorator: CommentHighlightDecorator;

  beforeEach(() => {
    container = createContainer();
    decorator = new CommentHighlightDecorator();
    decorator.setContainer(container);
  });

  afterEach(() => {
    decorator.destroy();
  });

  // ── No active comment ──────────────────────────────────────────────

  describe('no active comment (uniform highlight)', () => {
    it('applies external highlight color to external comments', () => {
      const span = commentSpan({ commentIds: ['c-1'] });
      container.appendChild(span);

      decorator.apply();

      expect(span.style.backgroundColor).toBe(EXT);
      expect(span.style.boxShadow).toBe('');
    });

    it('applies internal highlight color to internal comments', () => {
      const span = commentSpan({ commentIds: ['c-1'], internalIds: ['c-1'] });
      container.appendChild(span);

      decorator.apply();

      expect(span.style.backgroundColor).toBe(INT);
    });

    it('applies uniform highlight to multiple elements', () => {
      const s1 = commentSpan({ commentIds: ['c-1'] });
      const s2 = commentSpan({ commentIds: ['c-2'], internalIds: ['c-2'] });
      container.append(s1, s2);

      decorator.apply();

      expect(s1.style.backgroundColor).toBe(EXT);
      expect(s2.style.backgroundColor).toBe(INT);
    });
  });

  // ── Active comment matches ─────────────────────────────────────────

  describe('active comment matches element', () => {
    it('applies active highlight to matching element', () => {
      const span = commentSpan({ commentIds: ['c-1'] });
      container.appendChild(span);

      setActiveCommentAndApply(decorator, 'c-1');

      expect(span.style.backgroundColor).toBe(EXT_ACTIVE);
      expect(span.style.boxShadow).toBe('');
    });

    it('applies internal active highlight when match is internal', () => {
      const span = commentSpan({ commentIds: ['c-1'], internalIds: ['c-1'] });
      container.appendChild(span);

      setActiveCommentAndApply(decorator, 'c-1');

      expect(span.style.backgroundColor).toBe(INT_ACTIVE);
    });

    it('fades non-matching elements when active is set', () => {
      const active = commentSpan({ commentIds: ['c-1'] });
      const other = commentSpan({ commentIds: ['c-2'] });
      container.append(active, other);

      setActiveCommentAndApply(decorator, 'c-1');

      expect(active.style.backgroundColor).toBe(EXT_ACTIVE);
      expect(other.style.backgroundColor).toBe(EXT_FADED);
    });

    it('uses internal faded color for non-matching internal comments', () => {
      const active = commentSpan({ commentIds: ['c-1'] });
      const other = commentSpan({ commentIds: ['c-2'], internalIds: ['c-2'] });
      container.append(active, other);

      setActiveCommentAndApply(decorator, 'c-1');

      expect(other.style.backgroundColor).toBe(INT_FADED);
    });
  });

  // ── Nested comments ────────────────────────────────────────────────

  describe('nested comments', () => {
    it('applies box-shadow when element has multiple comment IDs and active matches', () => {
      const span = commentSpan({ commentIds: ['c-1', 'c-2'] });
      container.appendChild(span);

      setActiveCommentAndApply(decorator, 'c-1');

      expect(span.style.backgroundColor).toBe(EXT_ACTIVE);
      expect(span.style.boxShadow).toContain(EXT_NESTED_BDR);
    });

    it('uses internal nested border when active comment is internal', () => {
      const span = commentSpan({ commentIds: ['c-1', 'c-2'], internalIds: ['c-1'] });
      container.appendChild(span);

      setActiveCommentAndApply(decorator, 'c-1');

      expect(span.style.boxShadow).toContain(INT_NESTED_BDR);
    });

    it('clears box-shadow when element has only one comment ID', () => {
      const span = commentSpan({ commentIds: ['c-1'] });
      span.style.boxShadow = 'stale';
      container.appendChild(span);

      setActiveCommentAndApply(decorator, 'c-1');

      expect(span.style.boxShadow).toBe('');
    });
  });

  // ── importedId matching ────────────────────────────────────────────

  describe('importedId matching', () => {
    it('matches active comment by importedId alias', () => {
      const span = commentSpan({
        commentIds: ['uuid-1'],
        importedIds: [{ importedId: 'w:comment-7', commentId: 'uuid-1' }],
      });
      container.appendChild(span);

      setActiveCommentAndApply(decorator, 'w:comment-7');

      expect(span.style.backgroundColor).toBe(EXT_ACTIVE);
    });

    it('uses correct internal flag when matched via importedId', () => {
      const span = commentSpan({
        commentIds: ['uuid-1'],
        internalIds: ['uuid-1'],
        importedIds: [{ importedId: 'w:comment-7', commentId: 'uuid-1' }],
      });
      container.appendChild(span);

      setActiveCommentAndApply(decorator, 'w:comment-7');

      expect(span.style.backgroundColor).toBe(INT_ACTIVE);
    });
  });

  // ── setActiveComment lifecycle ─────────────────────────────────────

  describe('setActiveComment', () => {
    it('returns true when value changes', () => {
      expect(decorator.setActiveComment('c-1')).toBe(true);
    });

    it('updates state without mutating DOM until apply() runs', () => {
      const span = commentSpan({ commentIds: ['c-1'] });
      container.appendChild(span);

      decorator.setActiveComment('c-1');
      expect(span.style.backgroundColor).toBe('');

      decorator.apply();
      expect(span.style.backgroundColor).toBe(EXT_ACTIVE);
    });

    it('returns false when value is the same', () => {
      decorator.setActiveComment('c-1');
      expect(decorator.setActiveComment('c-1')).toBe(false);
    });

    it('reverts to uniform highlight when set to null', () => {
      const span = commentSpan({ commentIds: ['c-1'] });
      container.appendChild(span);

      setActiveCommentAndApply(decorator, 'c-1');
      expect(span.style.backgroundColor).toBe(EXT_ACTIVE);

      setActiveCommentAndApply(decorator, null);
      expect(span.style.backgroundColor).toBe(EXT);
    });

    it('exposes active comment ID via getter', () => {
      expect(decorator.getActiveCommentId()).toBe(null);
      decorator.setActiveComment('c-1');
      expect(decorator.getActiveCommentId()).toBe('c-1');
    });

    it('keeps CSS-variable-backed colors on repeated apply() calls when the browser accepts them', () => {
      const span = commentSpan({ commentIds: ['c-1'] });
      container.appendChild(span);

      setActiveCommentAndApply(decorator, 'c-1');
      expect(span.style.backgroundColor).toBe(EXT_ACTIVE);

      decorator.apply();

      expect(span.style.backgroundColor).toBe(EXT_ACTIVE);
    });

    it('falls back to plain colors when the engine rejects CSS variables', () => {
      const span = commentSpan({ commentIds: ['c-1', 'c-2'] });
      const restoreStyles = rejectCssVariables(span);
      container.appendChild(span);

      try {
        setActiveCommentAndApply(decorator, 'c-1');

        expect(span.style.backgroundColor).toBe('#B1124B66');
        expect(span.style.boxShadow).toBe('inset 1px 0 0 #B1124B99, inset -1px 0 0 #B1124B99');
      } finally {
        restoreStyles();
      }
    });
  });

  // ── Track change focused ───────────────────────────────────────────

  describe('track change focused', () => {
    it('adds track-change-focused class when ID matches active comment', () => {
      const tc = trackChangeSpan('tc-1');
      container.appendChild(tc);

      setActiveCommentAndApply(decorator, 'tc-1');

      expect(tc.classList.contains('track-change-focused')).toBe(true);
    });

    it('removes track-change-focused class when active changes', () => {
      const tc = trackChangeSpan('tc-1');
      container.appendChild(tc);

      setActiveCommentAndApply(decorator, 'tc-1');
      expect(tc.classList.contains('track-change-focused')).toBe(true);

      setActiveCommentAndApply(decorator, 'other');
      expect(tc.classList.contains('track-change-focused')).toBe(false);
    });

    it('removes class when active is cleared', () => {
      const tc = trackChangeSpan('tc-1');
      container.appendChild(tc);

      setActiveCommentAndApply(decorator, 'tc-1');
      setActiveCommentAndApply(decorator, null);

      expect(tc.classList.contains('track-change-focused')).toBe(false);
    });

    it('adds track-change-focused class when active tracked-change aliases match a rendered raw id', () => {
      const tc = trackChangeSpan('raw-tc-1');
      container.appendChild(tc);

      decorator.setActiveTrackChangeIds(['public-tc-1', 'raw-tc-1']);
      decorator.apply();

      expect(tc.classList.contains('track-change-focused')).toBe(true);
    });

    it('matches comma-separated rendered tracked-change ids and preferred target ids', () => {
      const tc = trackChangeSpan('raw-parent');
      tc.dataset.trackChangeIds = 'raw-parent,raw-child';
      tc.dataset.trackChangePreferredTargetId = 'raw-child';
      container.appendChild(tc);

      decorator.setActiveTrackChangeIds(['raw-child']);
      decorator.apply();

      expect(tc.classList.contains('track-change-focused')).toBe(true);
    });
  });

  // ── destroy ────────────────────────────────────────────────────────

  describe('destroy', () => {
    it('clears all applied styles', () => {
      const span = commentSpan({ commentIds: ['c-1', 'c-2'] });
      const tc = trackChangeSpan('c-1');
      container.append(span, tc);

      setActiveCommentAndApply(decorator, 'c-1');
      expect(span.style.backgroundColor).not.toBe('');
      expect(tc.classList.contains('track-change-focused')).toBe(true);

      decorator.destroy();

      expect(span.style.backgroundColor).toBe('');
      expect(span.style.boxShadow).toBe('');
      expect(tc.classList.contains('track-change-focused')).toBe(false);
    });
  });

  // ── Edge cases ─────────────────────────────────────────────────────

  // ── SD-2528 P2 #2: comment fill vs tracked-change background ───────
  //
  // Per layout-engine styles.ts, only `.track-insert-dec.highlighted` and
  // `.track-delete-dec.highlighted` paint a background; `.track-format-dec`
  // only paints a `border-bottom`. The `.highlighted` modifier is ONLY
  // applied in "review" (All Markup) mode — Original and Final modes use
  // `.hidden` / `.normal` / `.before` and paint no background.
  //
  // The decorator must therefore suppress its comment-fill repaint ONLY in
  // the narrow case where the TC actually paints a competing background.
  // Otherwise the comment highlight is cleared with nothing to replace it
  // and the comment becomes invisible in Original / Final / format-only.
  describe('tracked-change-anchored elements (SD-2528 P2 #2)', () => {
    const commentClass = 'superdoc-comment-highlight';

    function tcCommentSpan(opts: { commentIds: string[]; tcClasses: string[] }): HTMLSpanElement {
      const el = commentSpan({ commentIds: opts.commentIds });
      el.classList.add(...opts.tcClasses);
      return el;
    }

    it('suppresses comment fill when element is track-insert-dec AND highlighted', () => {
      const span = tcCommentSpan({ commentIds: ['c-1'], tcClasses: ['track-insert-dec', 'highlighted'] });
      container.appendChild(span);

      decorator.apply();

      expect(span.style.backgroundColor).toBe('');
      expect(span.classList.contains(commentClass)).toBe(true);
    });

    it('suppresses comment fill when element is track-delete-dec AND highlighted', () => {
      const span = tcCommentSpan({ commentIds: ['c-1'], tcClasses: ['track-delete-dec', 'highlighted'] });
      container.appendChild(span);

      decorator.apply();

      expect(span.style.backgroundColor).toBe('');
    });

    it('keeps comment fill when track-insert-dec is present but .highlighted is NOT (Original/Final mode)', () => {
      // In Original/Final modes the painter applies `.hidden` / `.normal` /
      // `.before` instead of `.highlighted`, so no green background is drawn.
      // The comment fill must remain visible — otherwise the comment bubble
      // disappears with no replacement paint.
      const span = tcCommentSpan({ commentIds: ['c-1'], tcClasses: ['track-insert-dec', 'normal'] });
      container.appendChild(span);

      decorator.apply();

      expect(span.style.backgroundColor).toBe(EXT);
    });

    it('keeps comment fill when track-delete-dec is present but .highlighted is NOT', () => {
      const span = tcCommentSpan({ commentIds: ['c-1'], tcClasses: ['track-delete-dec', 'hidden'] });
      container.appendChild(span);

      decorator.apply();

      expect(span.style.backgroundColor).toBe(EXT);
    });

    it('keeps comment fill on track-format-dec.highlighted — format changes paint only a border, not a background', () => {
      const span = tcCommentSpan({ commentIds: ['c-1'], tcClasses: ['track-format-dec', 'highlighted'] });
      container.appendChild(span);

      decorator.apply();

      expect(span.style.backgroundColor).toBe(EXT);
    });

    it('still suppresses comment fill in the active highlight branch when TC paints', () => {
      const span = tcCommentSpan({ commentIds: ['c-1'], tcClasses: ['track-insert-dec', 'highlighted'] });
      container.appendChild(span);

      setActiveCommentAndApply(decorator, 'c-1');

      expect(span.style.backgroundColor).toBe('');
    });

    it('still suppresses comment fill in the faded branch when TC paints and a different comment is active', () => {
      const span = tcCommentSpan({ commentIds: ['c-1'], tcClasses: ['track-delete-dec', 'highlighted'] });
      container.appendChild(span);

      setActiveCommentAndApply(decorator, 'other');

      expect(span.style.backgroundColor).toBe('');
    });

    it('keeps faded comment fill in Original mode (track-insert-dec without .highlighted)', () => {
      const span = tcCommentSpan({ commentIds: ['c-1'], tcClasses: ['track-insert-dec', 'normal'] });
      container.appendChild(span);

      setActiveCommentAndApply(decorator, 'other');

      expect(span.style.backgroundColor).toBe(EXT_FADED);
    });
  });

  describe('edge cases', () => {
    it('apply() is a no-op when no container is set', () => {
      const dec = new CommentHighlightDecorator();
      // Should not throw
      dec.apply();
      dec.setActiveComment('c-1');
      dec.apply();
    });

    it('skips elements without data-comment-ids', () => {
      const span = document.createElement('span');
      span.classList.add('superdoc-comment-highlight');
      container.appendChild(span);

      // Should not throw
      decorator.apply();
      expect(span.style.backgroundColor).toBe('');
    });
  });
});
