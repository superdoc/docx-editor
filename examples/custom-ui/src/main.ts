import { attachBold } from './bold';
import { attachFontSize } from './font-size';
import { attachTableGrid } from './table-grid';
import { SuperDoc } from 'superdoc';
import 'superdoc/style.css';

declare global {
  interface Window {
    customUiExample: SuperDoc;
  }
}

const boldButton = document.querySelector<HTMLButtonElement>('#bold');
const fontSizeSelect = document.querySelector<HTMLSelectElement>('#font-size');
const tableGrid = document.querySelector<HTMLElement>('#table-grid');
const exportButton = document.querySelector<HTMLButtonElement>('#export-docx');
const status = document.querySelector<HTMLSpanElement>('#status');
const imageToolbar = document.querySelector<HTMLElement>('#image-toolbar');
const imageLabel = document.querySelector<HTMLSpanElement>('#selected-image');
const cropButton = document.querySelector<HTMLButtonElement>('#crop-image');
const resizeButton = document.querySelector<HTMLButtonElement>('#resize-image');
const widthInput = document.querySelector<HTMLInputElement>('#image-width');
const heightInput = document.querySelector<HTMLInputElement>('#image-height');
const imageStatus = document.querySelector<HTMLSpanElement>('#image-status');

if (!boldButton || !fontSizeSelect || !tableGrid || !exportButton || !status) throw new Error('The custom controls are missing.');
if (!imageToolbar || !imageLabel || !cropButton || !resizeButton || !widthInput || !heightInput || !imageStatus) {
  throw new Error('The image controls are missing.');
}

let stopBold: (() => void) | null = null;
let stopFontSize: (() => void) | null = null;
let stopTableGrid: (() => void) | null = null;
let stopImages: (() => void) | null = null;
let releaseImageToolbar: (() => void) | null = null;
let imageActionPending = false;

const superdoc = new SuperDoc({
  selector: '#editor',
  document: new URLSearchParams(location.search).has('images') ? '/images.docx' : '/sample.docx',
  ui: { toolbar: false },
  onReady: ({ superdoc: readySuperDoc }) => {
    stopBold?.();
    stopFontSize?.();
    stopTableGrid?.();
    stopImages?.();
    releaseImageToolbar?.();
    releaseImageToolbar = readySuperDoc.ui.selection.registerExternalToolbar(imageToolbar);
    stopImages = readySuperDoc.ui.selection.observe((snapshot) => {
      imageLabel.textContent = snapshot.selectedImage ? `Selected image: ${snapshot.selectedImage.sdImageId}` : 'Click a picture to edit it.';
      const disabled = imageActionPending || !snapshot.selectedImage;
      cropButton.disabled = disabled;
      resizeButton.disabled = disabled;
      widthInput.disabled = disabled;
      heightInput.disabled = disabled;
    });
    stopBold = attachBold(readySuperDoc, boldButton, status);
    stopFontSize = attachFontSize(readySuperDoc, fontSizeSelect, status);
    stopTableGrid = attachTableGrid(readySuperDoc, tableGrid, status);
    exportButton.disabled = false;
    status.textContent = 'Select text to format it.';
  },
  onException: ({ error }) => {
    status.textContent = 'The document could not be opened.';
    console.error(error);
  },
});
window.customUiExample = superdoc;
Object.assign(window, { superdoc });

const editImage = async (operation: 'crop' | 'resize'): Promise<void> => {
  const editor = superdoc.activeEditor;
  const doc = editor?.doc;
  const selected = superdoc.ui.selection.getSnapshot().selectedImage;
  if (imageActionPending || !doc || !selected) return;
  imageActionPending = true;
  cropButton.disabled = true;
  resizeButton.disabled = true;
  try {
    const image = await doc.images.get({ imageId: selected.sdImageId });
    if (superdoc.activeEditor !== editor || superdoc.ui.selection.getSnapshot().selectedImage !== selected) return;
    if (image.sdImageId !== selected.sdImageId) return;
    const width = Number(widthInput.value);
    const height = Number(heightInput.value);
    if (operation === 'resize' && (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0)) {
      imageStatus.textContent = 'Enter positive dimensions.';
      return;
    }
    const receipt = operation === 'crop'
      ? await doc.images.crop({ imageId: selected.sdImageId, crop: { left: 25 } })
      : await doc.images.setSize({ imageId: selected.sdImageId, size: { width, height, unit: 'px' } });
    imageStatus.textContent = receipt.success ? (operation === 'crop' ? 'Image cropped.' : 'Image resized.') : 'The image was not changed.';
  } catch (error) {
    imageStatus.textContent = 'The image could not be changed. Select it again.';
    console.error(error);
  } finally {
    imageActionPending = false;
    const disabled = !superdoc.ui.selection.getSnapshot().selectedImage;
    cropButton.disabled = disabled;
    resizeButton.disabled = disabled;
    widthInput.disabled = disabled;
    heightInput.disabled = disabled;
  }
};

cropButton.addEventListener('click', () => { void editImage('crop'); });
resizeButton.addEventListener('click', () => { void editImage('resize'); });

exportButton.addEventListener('click', async () => {
  exportButton.disabled = true;
  try {
    await superdoc.export({ exportType: ['docx'], exportedName: 'custom-ui' });
  } finally {
    exportButton.disabled = false;
  }
});

window.addEventListener('beforeunload', () => {
  stopBold?.();
  stopFontSize?.();
  stopTableGrid?.();
  stopImages?.();
  releaseImageToolbar?.();
  superdoc.destroy();
});
