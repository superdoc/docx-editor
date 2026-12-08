export const IMAGE_PICKER_ACCEPT = '.png,.jpg,.jpeg,image/png,image/jpeg';

const SUPPORTED_IMAGE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg']);
const SUPPORTED_IMAGE_EXTENSIONS = /\.(png|jpe?g)$/i;

type NamedBlob = Blob & { name?: string };

interface ImageFilePickerOptions {
  ownerDocument?: Document;
  onPick?: (file: File) => void | Promise<void>;
  onError?: (error: unknown) => void;
}

interface ImageFilePicker {
  input: HTMLInputElement;
  open: () => void;
  destroy: () => void;
}

export function isSupportedImageFile(file: NamedBlob | null | undefined): boolean {
  if (!file) return false;
  const type = typeof file.type === 'string' ? file.type.toLowerCase() : '';
  if (type) return SUPPORTED_IMAGE_MIME_TYPES.has(type);
  return SUPPORTED_IMAGE_EXTENSIONS.test(String(file.name ?? ''));
}

export function fileToDataUri(file: NamedBlob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(normalizeImageDataUri(String(reader.result), file));
    reader.onerror = () => reject(reader.error ?? new Error('image-read-failed'));
    reader.readAsDataURL(file);
  });
}

function normalizeImageDataUri(dataUri: string, file: NamedBlob | null | undefined): string {
  const match = /^data:([^;,]*);base64,/.exec(dataUri);
  if (!match) return dataUri;
  const mime = match[1].toLowerCase();
  if (SUPPORTED_IMAGE_MIME_TYPES.has(mime)) return dataUri;
  const name = String(file?.name ?? '');
  const inferred = /\.jpe?g$/i.test(name) ? 'image/jpeg' : /\.png$/i.test(name) ? 'image/png' : null;
  if (!inferred) return dataUri;
  return `data:${inferred};base64,${dataUri.slice(match[0].length)}`;
}

export async function resolveImageSrc(
  file: File,
  handleImageUpload: ((file: File) => Promise<string>) | null | undefined,
): Promise<string> {
  if (typeof handleImageUpload === 'function') {
    const result = await handleImageUpload(file);
    if (typeof result !== 'string' || result.trim() === '') {
      throw new Error('handleImageUpload returned an empty result');
    }
    if (result.startsWith('data:')) return result;
    return embedRemoteImage(result, file);
  }
  return fileToDataUri(file);
}

async function embedRemoteImage(url: string, pickedFile: File | null | undefined): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`image fetch failed: ${response.status}`);
  }
  const blob = await response.blob();
  const urlName = /\.(?:png|jpe?g)(?:$|[?#])/i.test(url) ? url.split(/[?#]/)[0] : '';
  const name = urlName || pickedFile?.name || '';
  return fileToDataUri(name ? Object.assign(blob, { name }) : blob);
}

export function createImageFilePicker({
  ownerDocument = document,
  onPick,
  onError,
}: ImageFilePickerOptions = {}): ImageFilePicker {
  const input = ownerDocument.createElement('input');
  input.type = 'file';
  input.accept = IMAGE_PICKER_ACCEPT;
  input.hidden = true;
  input.tabIndex = -1;
  input.setAttribute('data-superdoc-image-picker', 'true');
  input.setAttribute('aria-hidden', 'true');
  input.addEventListener('change', () => {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    if (!isSupportedImageFile(file)) {
      onError?.(new Error(`unsupported image type: ${file.type || file.name}`));
      return;
    }
    try {
      const result = onPick?.(file);
      if (result && typeof result.then === 'function') {
        result.catch((error: unknown) => onError?.(error));
      }
    } catch (error) {
      onError?.(error);
    }
  });
  ownerDocument.body?.appendChild(input);
  return {
    input,
    open() {
      input.click();
    },
    destroy() {
      input.remove();
    },
  };
}
