import type { SuperDoc } from 'superdoc';

declare const superdoc: SuperDoc;

const whiteboard = superdoc.whiteboard;
if (whiteboard) {
  whiteboard.on('change', (data) => {
    const pages = data.pages;
    const firstKey = Object.keys(pages)[0];
    if (firstKey !== undefined) {
      const page = pages[firstKey]!;
      void page.images;
    }

    const pageSizes = data.meta.pageSizes;
    const firstSizeKey = Object.keys(pageSizes)[0];
    if (firstSizeKey !== undefined) {
      const size = pageSizes[firstSizeKey]!;
      const width: number = size.width;
      const height: number = size.height;
      const originalWidth: number | null = size.originalWidth;
      const originalHeight: number | null = size.originalHeight;
      void width;
      void height;
      void originalWidth;
      void originalHeight;
    }
    const version: 1 = data.version;
    void version;
  });

  whiteboard.on('setData', (pages) => {
    const count: number = pages.length;
    void count;
  });

  whiteboard.on('tool', (tool) => {
    const name: string = tool;
    void name;
  });

  whiteboard.on('enabled', (enabled) => {
    const flag: boolean = enabled;
    void flag;
  });

  whiteboard.on('opacity', (opacity) => {
    const value: number = opacity;
    void value;
  });

  // @ts-expect-error SD-3213: WhiteboardEventMap is closed; unknown events are not allowed.
  whiteboard.on('not-a-real-event', () => {});

  whiteboard.setWhiteboardData(whiteboard.getWhiteboardData());

  whiteboard.setWhiteboardData({ pages: {} });
}
