import { descriptionParts } from './page-description';
import data from './word-compatibility-data.json';
import testDocumentManifest from './word-compatibility-test-docs.json';

const ratingValues = ['Full', 'Partial', 'Not yet', 'N/A'] as const;
const demoKinds = ['docs', 'site', 'app', 'github'] as const;
const iconTags = ['path', 'circle', 'rect', 'line'] as const;

export type Rating = (typeof ratingValues)[number];
export type DemoKind = (typeof demoKinds)[number];
export type RatingKey = 'rendering' | 'api' | 'roundtrip';
export type IconShape = { tag: (typeof iconTags)[number]; attributes: Record<string, string> };
export type CompatibilityLink = { title: string; url: string };
export type CompatibilityDemo = CompatibilityLink & { kind: DemoKind; icon: IconShape[] };

export type CompatibilityRow = {
  id: string;
  section: string;
  feature: string;
  ratings: Record<RatingKey, Rating>;
  builtInUi: boolean;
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

export const builtInUiColumn = {
  label: 'Built-in UI',
  description: 'Whether people can change the feature with the built-in toolbar, menus, and panels.',
};
export const builtInUiText = (row: { builtInUi: boolean }) => (row.builtInUi ? 'Yes' : 'No');

export const ratingSummaryText: Record<RatingKey, string> = {
  rendering:
    'The SuperDoc DOCX Editor displays the document feature from the DOCX as MS Word does. It renders directly from OOXML, with no HTML conversion step.',
  api: 'Document features can be programmatically read and updated through the [Document API](/document-api/reference). This enables full [UI Customization](/editor/custom-ui/overview) and browser or server-side headless control of the DOCX ([CLI, SDKs](/resources/how-superdoc-works#choose-an-execution-surface)).',
  roundtrip: 'The document feature survives import, export, and opens as intended in MS Word.',
};

export const summaryTextParts = (text: string) => descriptionParts(text);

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

export type ColumnIconKey = RatingKey | 'builtInUi' | 'notes' | 'docs' | 'demos' | 'apiRefs' | 'ooxml';
export const columnIcons: Record<ColumnIconKey, readonly IconShape[]> = {
  rendering: toShapes(data.columnIcons.rendering),
  builtInUi: toShapes(data.columnIcons.ui),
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

const builtInUiRatings: readonly Rating[] = ['Full', 'Partial'];

export const compatibilityRows: readonly CompatibilityRow[] = data.rows.map((row) => ({
  id: row.id,
  section: row.section,
  feature: row.feature,
  ratings: {
    rendering: oneOf(ratingValues, row.rendering, 'rating'),
    api: oneOf(ratingValues, row.api, 'rating'),
    roundtrip: oneOf(ratingValues, row.roundtrip, 'rating'),
  },
  builtInUi: builtInUiRatings.includes(oneOf(ratingValues, row.ui, 'rating')),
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

export type RatingSummary = {
  counts: Record<Rating, number>;
  applicable: number;
  supportedPercent: number;
  fullPercent: number;
};

function summarize(values: readonly Rating[]): RatingSummary {
  const counts: Record<Rating, number> = { Full: 0, Partial: 0, 'Not yet': 0, 'N/A': 0 };
  for (const value of values) counts[value] += 1;
  const applicable = values.length - counts['N/A'];
  const percent = (count: number) => (applicable === 0 ? 0 : Math.round((100 * count) / applicable));
  return {
    counts,
    applicable,
    supportedPercent: percent(counts.Full + counts.Partial),
    fullPercent: percent(counts.Full),
  };
}

const ratingsIn = (key: RatingKey) => compatibilityRows.map((row) => row.ratings[key]);

export const compatibilitySummary: {
  features: number;
  sections: number;
  columns: Record<RatingKey, RatingSummary>;
  overall: RatingSummary;
} = {
  features: compatibilityRows.length,
  sections: compatibilitySections.length,
  columns: {
    rendering: summarize(ratingsIn('rendering')),
    api: summarize(ratingsIn('api')),
    roundtrip: summarize(ratingsIn('roundtrip')),
  },
  overall: summarize(ratingColumns.flatMap((column) => ratingsIn(column.key))),
};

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
  const header = `| Feature | ${ratingColumns.map((column) => column.label).join(' | ')} | Notes | ${builtInUiColumn.label} |`;
  const divider = `| --- | ${ratingColumns.map(() => '---').join(' | ')} | --- | --- |`;
  const sections = compatibilitySections.map((section) => {
    const rows = compatibilityRows
      .filter((row) => row.section === section)
      .map(
        (row) =>
          `| ${markdownCell(row.feature)} | ${ratingColumns.map((column) => row.ratings[column.key]).join(' | ')} | ${markdownCell(row.note)} | ${builtInUiText(row)} |`,
      );
    return [`### ${section}`, '', header, divider, ...rows, ''].join('\n');
  });
  const { features, overall, columns } = compatibilitySummary;
  const summaryRow = (label: string, summary: RatingSummary) =>
    `| ${label} | ${ratings.map((rating) => summary.counts[rating]).join(' | ')} | ${summary.supportedPercent}% |`;
  const summary = [
    `${overall.supportedPercent}% of ratings are Full or Partial across ${features} Word features in ${compatibilitySections.length} areas, and ${overall.fullPercent}% are Full. Percentages leave out ratings marked N/A.`,
    '',
    `| Rating column | ${ratings.join(' | ')} | Full or Partial |`,
    `| --- | ${ratings.map(() => '---').join(' | ')} | --- |`,
    ...ratingColumns.map((column) => summaryRow(column.label, columns[column.key])),
    summaryRow('All ratings', overall),
  ];
  const meanings = ratingColumns.map((column) => `- **${column.label}:** ${ratingSummaryText[column.key]}`);
  return ['> **Interactive table: Word compatibility**', '', ...summary, '', ...meanings, '', ...sections].join('\n');
}
