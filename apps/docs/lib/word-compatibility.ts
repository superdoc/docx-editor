import { descriptionParts } from './page-description';
import data from './word-compatibility-data.json';
import testDocumentManifest from './word-compatibility-test-docs.json';

const ratingValues = ['Full', 'Partial', 'Not yet', 'N/A'] as const;
const demoKinds = ['docs', 'site', 'app', 'github'] as const;
const iconTags = ['path', 'circle', 'rect', 'line'] as const;

export type Rating = (typeof ratingValues)[number];
export type DemoKind = (typeof demoKinds)[number];
export type RatingKey = 'rendering' | 'ui' | 'api' | 'roundtrip';
export type IconShape = { tag: (typeof iconTags)[number]; attributes: Record<string, string> };
export type CompatibilityLink = { title: string; url: string };
export type CompatibilityDemo = CompatibilityLink & { kind: DemoKind; icon: IconShape[] };

export type CompatibilityRow = {
  id: string;
  section: string;
  feature: string;
  ratings: Record<RatingKey, Rating>;
  note: string;
  ooxml: string[];
  docs: CompatibilityLink[];
  demos: CompatibilityDemo[];
  apiRefs: CompatibilityLink[];
};

export const ratings: readonly Rating[] = ratingValues;
export const ratingSlugs: Record<Rating, string> = {
  Full: 'full',
  Partial: 'partial',
  'Not yet': 'not-yet',
  'N/A': 'na',
};

export const ratingColumns: readonly { key: RatingKey; label: string; description: string }[] = [
  {
    key: 'rendering',
    label: 'Editor rendering',
    description: 'The Editor displays the feature from the DOCX as Word does.',
  },
  {
    key: 'ui',
    label: 'Built-in UI editing',
    description: 'People can change the feature with the built-in toolbar, menus, and panels.',
  },
  {
    key: 'api',
    label: 'Programmatic editing',
    description: 'Your code can read or change the feature through the Document API or a custom UI.',
  },
  {
    key: 'roundtrip',
    label: 'Word round-trip',
    description: 'The feature survives export and opens unchanged in Microsoft Word.',
  },
];

export const ratingCallout: readonly { key: RatingKey; label: string; text: string }[] = [
  {
    key: 'rendering',
    label: 'Editor rendering',
    text: 'SuperDoc’s Editor renders DOCX files directly from OOXML, with no HTML conversion step.',
  },
  { key: 'ui', label: 'Built-in UI editing', text: 'Use SuperDoc’s Built-in UI for everyday editing.' },
  {
    key: 'api',
    label: 'Programmatic editing',
    text: 'On top of the [Document API](/document-api/reference), you can build your own [Custom UI](/editor/custom-ui/overview) with advanced actions.',
  },
];

export const calloutParts = (text: string) => descriptionParts(text);

export const demoSources: Record<DemoKind, string> = {
  docs: 'Interactive docs demo',
  site: 'superdoc.dev test document',
  app: 'Demo app',
  github: 'GitHub example',
};

function oneOf<T extends string>(values: readonly T[], value: string, label: string): T {
  const match = values.find((candidate) => candidate === value);
  if (!match) throw new Error(`Unknown Word compatibility ${label}: ${value}`);
  return match;
}

function toShapes(shapes: readonly { tag: string; attributes: object }[]): IconShape[] {
  return shapes.map((shape) => ({
    tag: oneOf(iconTags, shape.tag, 'icon shape'),
    attributes: Object.fromEntries(Object.entries(shape.attributes).map(([key, value]) => [key, String(value)])),
  }));
}

const icons = new Map(Object.entries(data.demoIcons).map(([name, shapes]) => [name, toShapes(shapes)]));
const sectionIconShapes = new Map(Object.entries(data.sectionIcons).map(([name, shapes]) => [name, toShapes(shapes)]));

export const allSectionsIcon: readonly IconShape[] = toShapes(data.allSectionsIcon);

export type ColumnIconKey = RatingKey | 'notes' | 'docs' | 'demos' | 'apiRefs' | 'ooxml';
export const columnIcons: Record<ColumnIconKey, readonly IconShape[]> = {
  rendering: toShapes(data.columnIcons.rendering),
  ui: toShapes(data.columnIcons.ui),
  api: toShapes(data.columnIcons.api),
  roundtrip: toShapes(data.columnIcons.roundtrip),
  notes: toShapes(data.columnIcons.notes),
  docs: toShapes(data.columnIcons.docs),
  demos: toShapes(data.columnIcons.demos),
  apiRefs: toShapes(data.columnIcons.apiRefs),
  ooxml: toShapes(data.columnIcons.ooxml),
};

export function sectionIcon(section: string): readonly IconShape[] {
  return sectionIconShapes.get(section) ?? allSectionsIcon;
}

export const compatibilityRows: readonly CompatibilityRow[] = data.rows.map((row) => ({
  id: row.id,
  section: row.section,
  feature: row.feature,
  ratings: {
    rendering: oneOf(ratingValues, row.rendering, 'rating'),
    ui: oneOf(ratingValues, row.ui, 'rating'),
    api: oneOf(ratingValues, row.api, 'rating'),
    roundtrip: oneOf(ratingValues, row.roundtrip, 'rating'),
  },
  note: row.note,
  ooxml: row.ooxml,
  docs: row.docs,
  demos: row.demos.map((demo) => ({
    title: demo.title,
    url: demo.url,
    kind: oneOf(demoKinds, demo.kind, 'demo source'),
    icon: icons.get(demo.icon) ?? [],
  })),
  apiRefs: row.apiRefs,
}));

export const compatibilitySections: readonly string[] = [...new Set(compatibilityRows.map((row) => row.section))];

export type CompatibilityTestDocument = { docx: string; wordImages: readonly string[] };

export const testDocuments: ReadonlyMap<string, CompatibilityTestDocument> = new Map(
  testDocumentManifest.documents.map((document) => [
    document.rowId,
    { docx: document.docx, wordImages: document.wordImages },
  ]),
);

export const testDocumentRenderer: { application: string; version: string } | null = testDocumentManifest.word;

function markdownCell(text: string) {
  return text.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
}

export function renderWordCompatibilityMarkdown() {
  const header = `| Feature | ${ratingColumns.map((column) => column.label).join(' | ')} | Notes |`;
  const divider = `| --- | ${ratingColumns.map(() => '---').join(' | ')} | --- |`;
  const sections = compatibilitySections.map((section) => {
    const rows = compatibilityRows
      .filter((row) => row.section === section)
      .map(
        (row) =>
          `| ${markdownCell(row.feature)} | ${ratingColumns.map((column) => row.ratings[column.key]).join(' | ')} | ${markdownCell(row.note)} |`,
      );
    return [`### ${section}`, '', header, divider, ...rows, ''].join('\n');
  });
  const callout = ratingCallout.map((item) => `- **${item.label}:** ${item.text}`);
  return ['> **Interactive table: Word compatibility**', '', ...callout, '', ...sections].join('\n');
}
