import generatedIconGallery from '@/generated/icon-gallery.json';

export type IconSurface = 'toolbar' | 'context-menu' | 'dialog' | 'find-replace' | 'on-page';

export type IconGalleryEntry = {
  id: string;
  surfaces: IconSurface[];
  toolbar?: string;
  shared?: string;
};

export type IconGallery = { icons: IconGalleryEntry[] };

export const iconSurfaceLabels: Readonly<Record<IconSurface, string>> = {
  toolbar: 'Toolbar',
  'context-menu': 'Context menu',
  dialog: 'Dialogs',
  'find-replace': 'Find and replace',
  'on-page': 'On-page controls',
};

function isIconSurface(surface: string): surface is IconSurface {
  return Object.hasOwn(iconSurfaceLabels, surface);
}

export const iconGallery: IconGallery = {
  icons: generatedIconGallery.icons.map(({ surfaces, ...entry }) => {
    if (!surfaces.every(isIconSurface)) {
      throw new Error(`Unknown surface in icon gallery for ${entry.id}`);
    }
    return { ...entry, surfaces };
  }),
};

export function iconSurfacesText(entry: IconGalleryEntry): string {
  return entry.surfaces.map((surface) => iconSurfaceLabels[surface]).join(', ');
}

export function renderIconGalleryMarkdown(gallery: IconGallery = iconGallery): string {
  const rows = gallery.icons.map((entry) => `| \`${entry.id}\` | ${iconSurfacesText(entry)} |`);
  return ['| `ui.icons` key | Appears in |', '| --- | --- |', ...rows, ''].join('\n');
}
