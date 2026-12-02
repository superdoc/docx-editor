/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { SuperDoc } from './SuperDoc.js';

const RISKY_ID = 'c"1\\';

function commentElement(commentIds: string) {
  const element = document.createElement('div');
  element.setAttribute('data-comment-ids', commentIds);
  const scrollIntoView = vi.fn();
  element.scrollIntoView = scrollIntoView;
  return { element, scrollIntoView };
}

function scrollHost(root: HTMLElement) {
  const setActiveComment = vi.fn();
  const superdoc: SuperDoc = Object.create(SuperDoc.prototype);
  Object.assign(superdoc, {
    config: { selector: root, modules: { comments: {} } },
    commentsStore: { setActiveComment },
  });
  return { superdoc, setActiveComment };
}

describe('SuperDoc.scrollToComment without CSS.escape', () => {
  beforeEach(() => {
    vi.stubGlobal('CSS', undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns false instead of throwing when an id with quotes and backslashes is absent', () => {
    const root = document.createElement('div');
    root.append(commentElement('other-comment').element);
    const { superdoc, setActiveComment } = scrollHost(root);

    expect(() => superdoc.scrollToComment(RISKY_ID)).not.toThrow();
    expect(superdoc.scrollToComment(RISKY_ID)).toBe(false);
    expect(superdoc.scrollToComment('trailing\\')).toBe(false);
    expect(setActiveComment).not.toHaveBeenCalled();
  });

  it('handles ids that contain CSS newline characters', () => {
    const root = document.createElement('div');
    const target = commentElement('line\nfeed\rreturn\fform');
    root.append(target.element);
    const { superdoc } = scrollHost(root);

    expect(() => superdoc.scrollToComment('absent\nid')).not.toThrow();
    expect(superdoc.scrollToComment('absent\nid')).toBe(false);
    expect(superdoc.scrollToComment('line\nfeed\rreturn\fform')).toBe(true);
    expect(target.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('scrolls to the element whose comment ids contain the exact id', () => {
    const root = document.createElement('div');
    const decoy = commentElement('c"1');
    const target = commentElement(RISKY_ID);
    root.append(decoy.element, target.element);
    const { superdoc, setActiveComment } = scrollHost(root);

    expect(superdoc.scrollToComment(RISKY_ID)).toBe(true);
    expect(target.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    expect(decoy.scrollIntoView).not.toHaveBeenCalled();
    expect(setActiveComment).toHaveBeenCalledWith(superdoc, RISKY_ID);
  });
});
