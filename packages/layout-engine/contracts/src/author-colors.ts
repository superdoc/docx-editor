import type { FlowBlock, Run, TrackChangeAuthor, TrackedChangeMeta } from './index.js';

export type TrackChangeAuthorColorResolver = (author: TrackChangeAuthor) => string | undefined;

export interface AuthorColorsConfig {
  enabled?: boolean;
  overrides?: Record<string, string>;
  resolve?: (author: TrackChangeAuthor) => string | undefined | null;
}

const FALLBACK_PALETTE = [
  '#1f6feb',
  '#d1242f',
  '#8250df',
  '#bf3989',
  '#1a7f37',
  '#9a6700',
  '#bc4c00',
  '#0969da',
  '#cf222e',
  '#6639ba',
  '#116329',
  '#7d4e00',
];

export const authorIdentityKey = (author: TrackChangeAuthor | undefined): string => {
  if (!author) return '';
  const name = typeof author.name === 'string' ? author.name : '';
  const email = typeof author.email === 'string' ? author.email : '';
  return `${name} ${email}`;
};

const hashString = (value: string): number => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};

export const fallbackAuthorColor = (author: TrackChangeAuthor | undefined): string => {
  const key = authorIdentityKey(author);
  const index = hashString(key) % FALLBACK_PALETTE.length;
  return FALLBACK_PALETTE[index]!;
};

const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

export const composeAuthorColorResolver = (
  config?: AuthorColorsConfig | null,
): TrackChangeAuthorColorResolver | undefined => {
  if (!config || config.enabled === false) return undefined;
  const overrides = config.overrides && typeof config.overrides === 'object' ? config.overrides : undefined;
  const resolve = typeof config.resolve === 'function' ? config.resolve : undefined;

  return (author: TrackChangeAuthor): string | undefined => {
    const safeAuthor = author ?? {};
    if (overrides) {
      if (isNonEmptyString(safeAuthor.email) && isNonEmptyString(overrides[safeAuthor.email])) {
        return overrides[safeAuthor.email];
      }
      if (isNonEmptyString(safeAuthor.name) && isNonEmptyString(overrides[safeAuthor.name])) {
        return overrides[safeAuthor.name];
      }
    }
    if (resolve) {
      try {
        const resolved = resolve(safeAuthor);
        if (isNonEmptyString(resolved)) return resolved;
      } catch {}
    }
    return fallbackAuthorColor(safeAuthor);
  };
};

export const authorFromTrackedChangeMeta = (meta: TrackedChangeMeta): TrackChangeAuthor => ({
  name: meta.author,
  email: meta.authorEmail,
  image: meta.authorImage,
});

const applyColorToLayer = (meta: TrackedChangeMeta, resolve: TrackChangeAuthorColorResolver | undefined): void => {
  const color = resolve?.(authorFromTrackedChangeMeta(meta));
  if (isNonEmptyString(color)) {
    meta.color = color;
    return;
  }
  delete meta.color;
};

const stampRunTrackedChangeColors = (run: Run, resolve: TrackChangeAuthorColorResolver | undefined): void => {
  if ('trackedChanges' in run && Array.isArray(run.trackedChanges)) {
    for (const layer of run.trackedChanges) {
      applyColorToLayer(layer, resolve);
    }
  }
  if ('trackedChange' in run && run.trackedChange) {
    applyColorToLayer(run.trackedChange, resolve);
  }
};

const stampBlockTrackedChangeColors = (
  block: FlowBlock | undefined,
  resolve: TrackChangeAuthorColorResolver | undefined,
): void => {
  if (!block) return;
  switch (block.kind) {
    case 'paragraph': {
      for (const run of block.runs) {
        stampRunTrackedChangeColors(run, resolve);
      }
      break;
    }
    case 'list': {
      for (const item of block.items) {
        stampBlockTrackedChangeColors(item.paragraph, resolve);
      }
      break;
    }
    case 'table': {
      for (const row of block.rows) {
        if (row.attrs?.trackedChange) {
          applyColorToLayer(row.attrs.trackedChange, resolve);
        }
        for (const cell of row.cells) {
          if (cell.attrs?.trackedChange) {
            applyColorToLayer(cell.attrs.trackedChange, resolve);
          }
          stampBlockTrackedChangeColors(cell.paragraph, resolve);
          if (Array.isArray(cell.blocks)) {
            for (const nested of cell.blocks) {
              stampBlockTrackedChangeColors(nested, resolve);
            }
          }
        }
      }
      break;
    }
    default:
      break;
  }
};

export const stampTrackedChangeColors = (
  blocks: FlowBlock[],
  resolve: TrackChangeAuthorColorResolver | undefined,
): void => {
  for (const block of blocks) {
    stampBlockTrackedChangeColors(block, resolve);
  }
};
