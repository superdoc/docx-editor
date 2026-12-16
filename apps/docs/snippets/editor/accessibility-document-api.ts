import type { SuperDoc } from 'superdoc';

type AltTextAnswer = { decorative: true } | { decorative: false; description: string };

declare function askAuthor(imageName: string): Promise<AltTextAnswer>;

// #region alt-text
async function describeImages(superdoc: SuperDoc) {
  const doc = superdoc.activeEditor?.doc;
  if (!doc) return;

  const { items } = await doc.images.list({});

  for (const { sdImageId } of items) {
    const { properties } = await doc.images.get({ imageId: sdImageId });
    if (properties.description || properties.decorative) continue;

    const answer = await askAuthor(properties.name ?? 'Image');

    if (answer.decorative) {
      await doc.images.setDecorative({ imageId: sdImageId, decorative: true });
    } else {
      await doc.images.setAltText({ imageId: sdImageId, description: answer.description });
    }
  }
}
// #endregion

export { describeImages };
