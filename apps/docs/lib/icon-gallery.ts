import generatedIconGallery from '@/generated/icon-gallery.json';

export type IconSurface = 'toolbar' | 'context-menu' | 'dialog' | 'find-replace' | 'on-page';

export type IconGalleryEntry = {
  id: string;
  surfaces: IconSurface[];
  toolbar?: string;
  shared?: string;
};

export type IconGallery = { icons: IconGalleryEntry[] };

export const iconGallery: IconGallery = generatedIconGallery as IconGallery;

export const iconSurfaceLabels: Readonly<Record<IconSurface, string>> = {
  toolbar: 'Toolbar',
  'context-menu': 'Context menu',
  dialog: 'Dialogs',
  'find-replace': 'Find and replace',
  'on-page': 'On-page controls',
};

export function iconSurfacesText(entry: IconGalleryEntry): string {
  return entry.surfaces.map((surface) => iconSurfaceLabels[surface]).join(', ');
}

export function renderIconGalleryMarkdown(gallery: IconGallery = iconGallery): string {
  const rows = gallery.icons.map((entry) => `| \`${entry.id}\` | ${iconSurfacesText(entry)} |`);
  return ['| `ui.icons` key | Appears in |', '| --- | --- |', ...rows, ''].join('\n');
}
