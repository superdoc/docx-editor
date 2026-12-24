/** @vitest-environment node */

import { expect, it } from 'vite-plus/test';
import { Whiteboard } from './Whiteboard.js';

it('replaces unmounted pages without a DOM', () => {
  const board = new Whiteboard();
  board.setWhiteboardData({ pages: { 0: {} } });
  board.setWhiteboardData({ pages: { 1: {} } });
  expect(board.getPages().map((page) => page.pageIndex)).toEqual([1]);
});
