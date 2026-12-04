import type { SuperDoc } from 'superdoc';

declare const superdoc: SuperDoc;

const whiteboard = superdoc.whiteboard;
if (whiteboard) {
  const data = whiteboard.getWhiteboardData();
  const pages = data.pages ?? {};
  const firstKey = Object.keys(pages)[0];
  if (firstKey !== undefined) {
    const page = pages[firstKey]!;

    const images = page.images;
    void images;

    // @ts-expect-error SD-3213: toJSON() return uses `images`, not `stickers`.
    void page.stickers;
  }

  const allPages = whiteboard.getPages();
  const firstPage = allPages[0];
  if (firstPage) {
    const firstStroke = firstPage.strokes[0];
    if (firstStroke) {
      const pointsN: number[][] = firstStroke.pointsN;
      const widthN: number | undefined = firstStroke.widthN;
      void pointsN;
      void widthN;

      // @ts-expect-error SD-3213: stored strokes have `pointsN`, not `points`.
      void firstStroke.points;
    }

    const firstText = firstPage.text[0];
    if (firstText) {
      const xN: number = firstText.xN;
      const yN: number = firstText.yN;
      const content: string = firstText.content;
      const fontSizeN: number | undefined = firstText.fontSizeN;
      const textWidthN: number | null | undefined = firstText.widthN;
      void xN;
      void yN;
      void content;
      void fontSizeN;
      void textWidthN;
    }

    const firstImage = firstPage.images[0];
    if (firstImage) {
      const xN: number = firstImage.xN;
      const imageWidthN: number | null | undefined = firstImage.widthN;
      const imageHeightN: number | null | undefined = firstImage.heightN;
      const src: string = firstImage.src;
      const stickerId: string | number | null | undefined = firstImage.stickerId;
      void xN;
      void imageWidthN;
      void imageHeightN;
      void src;
      void stickerId;
    }
  }

  whiteboard.register('stickers', [{ id: 's1', label: 'sticker' }]);
  const items = whiteboard.getType('stickers');
  if (items) {
    const first = items[0];
    if (first) {
      const id: string | number | undefined = first.id;
      void id;

      const label = first['label'];
      // @ts-expect-error SD-3213: arbitrary registry fields are unknown, not any.
      label.toUpperCase();
      void label;
    }
  }
}
