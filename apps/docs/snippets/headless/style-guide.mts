import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { SuperDocClient, type SuperDocDocument } from '@superdoc/sdk';

type Props = Record<string, unknown>;
type Theme = Awaited<ReturnType<SuperDocDocument['styles']['getTheme']>>['theme'];
type CatalogStyle = Awaited<ReturnType<SuperDocDocument['styles']['getCatalog']>>['styles'][number];
type CatalogPreview = NonNullable<CatalogStyle['preview']>;
type MatchItem = Awaited<ReturnType<SuperDocDocument['query']['match']>>['items'][number];
type TextRun = Extract<MatchItem, { matchKind: 'text' }>['blocks'][number]['runs'][number];
type StyleInput = Parameters<SuperDocDocument['styles']['create']>[0];
type RunPatch = NonNullable<StyleInput['run']>;
type ParagraphPatch = NonNullable<StyleInput['paragraph']>;
type ColorPatch = NonNullable<RunPatch['color']>;
type FontPatch = NonNullable<RunPatch['fontFamily']>;

type StyleMetadata = Partial<
  Pick<
    CatalogStyle,
    'aliases' | 'locked' | 'custom' | 'priority' | 'qFormat' | 'hidden' | 'semiHidden' | 'unhideWhenUsed'
  >
>;

type GuideStyle = {
  id: string;
  name: string;
  type: 'paragraph' | 'character';
  basedOn: string | null;
  next: string | null;
  metadata: StyleMetadata;
  editable: boolean;
  authored: { paragraph?: Props | undefined; run?: Props | undefined };
  resolved?: { paragraph?: unknown; run: unknown };
  provenance?: { paragraph?: unknown; run: unknown };
  preview?: CatalogPreview['css'];
  previewSources?: CatalogPreview['sources'];
  changed?: boolean;
};

type Guide = {
  theme: {
    source: Theme['source'];
    colors: Theme['colorScheme'];
    fonts: Theme['fontScheme'];
    colorMapping: Theme['colorSchemeMapping'];
  };
  defaults: { run?: Props | undefined; paragraph?: unknown; resolvedRun?: unknown; changed?: boolean };
  styles: GuideStyle[];
  sample: { text: string; styleId: TextRun['styleId']; effective: TextRun['styles']['effective'] } | null;
};

const SAMPLE_TEXT = 'Master Services Agreement';
const FONT_KEYS = ['ascii', 'hAnsi', 'eastAsia', 'cs', 'asciiTheme', 'hAnsiTheme', 'eastAsiaTheme', 'hint'] as const;

const client = new SuperDocClient({
  user: { name: 'Style guide builder', email: 'styles@example.com' },
  startupTimeoutMs: 30_000,
});

try {
  await client.connect();

  const firm = await client.open({ doc: './firm-document.docx' });
  try {
    const guide = await extractGuide(firm);
    await writeFile('./style-guide.json', JSON.stringify(guide, null, 2));

    editGuide(guide);

    await writeGuide(firm, guide);
    await firm.save({ out: './style-guide-template.docx', force: true });
  } finally {
    await firm.close({ discard: true });
  }

  const draft = await client.open({ doc: './draft.docx' });
  try {
    const templatePath = path.resolve('./style-guide-template.docx');

    const preview = requireTemplateSuccess(
      await draft.templates.apply({ source: { kind: 'path', path: templatePath }, dryRun: true }),
    );
    console.log(
      'Would apply:',
      preview.appliedScopes.map((entry) => entry.scope),
    );
    console.log('Skipped:', preview.skippedScopes);
    console.log('Never applied:', preview.unsupportedItems);
    console.log('Warnings:', preview.warnings);

    requireTemplateSuccess(await draft.templates.apply({ source: { kind: 'path', path: templatePath } }));
    await draft.save({ out: './draft.styled.docx', force: true });
  } finally {
    await draft.close({ discard: true });
  }
} finally {
  await client.dispose();
}

function requireTemplateSuccess<Receipt>(receipt: Receipt): Receipt {
  if (field(receipt, 'success') === true) return receipt;
  const failure = field(receipt, 'failure');
  const code = readString(field(failure, 'code'), 'failure.code');
  const message = readString(field(failure, 'message'), 'failure.message');
  throw new Error(`templates.apply failed with ${code}: ${message}`);
}

async function extractGuide(doc: SuperDocDocument): Promise<Guide> {
  const { theme } = await doc.styles.getTheme({});
  if (theme.source === 'fallback') {
    console.warn('The document has no usable theme. Theme values are the Office defaults.');
  }

  const model = await doc.get({ options: { includeResolved: true, includeProvenance: true } });
  const catalog = await doc.styles.getCatalog({ includePreview: true });

  const styles: GuideStyle[] = [];
  for (const item of catalog.styles) {
    const paragraphStyle = toRecord(field(field(model.styles, 'paragraph'), item.id));
    const characterStyle = toRecord(field(field(model.styles, 'character'), item.id));
    const common = {
      id: item.id,
      name: item.name,
      basedOn: item.basedOn,
      next: item.next,
      metadata: {
        aliases: item.aliases,
        locked: item.locked,
        custom: item.custom,
        priority: item.priority,
        qFormat: item.qFormat,
        hidden: item.hidden,
        semiHidden: item.semiHidden,
        unhideWhenUsed: item.unhideWhenUsed,
      },
      editable: item.link === null,
      preview: item.preview?.css,
      previewSources: item.preview?.sources,
    };

    if (paragraphStyle) {
      styles.push({
        ...common,
        type: 'paragraph',
        authored: { paragraph: toRecord(paragraphStyle.props), run: toRecord(paragraphStyle.runProps) },
        resolved: { paragraph: paragraphStyle.resolved, run: paragraphStyle.resolvedRun },
        provenance: { paragraph: paragraphStyle.provenance, run: paragraphStyle.runProvenance },
      });
    } else if (characterStyle) {
      styles.push({
        ...common,
        type: 'character',
        authored: { run: toRecord(characterStyle.props) },
        resolved: { run: characterStyle.resolved },
        provenance: { run: characterStyle.provenance },
      });
    }
  }

  const match = await doc.query.match({
    select: { type: 'text', pattern: SAMPLE_TEXT },
    require: 'first',
  });
  const sample = match.items[0];
  const sampleRun = sample?.matchKind === 'text' ? sample.blocks[0]?.runs[0] : undefined;

  return {
    theme: {
      source: theme.source,
      colors: theme.colorScheme,
      fonts: theme.fontScheme,
      colorMapping: theme.colorSchemeMapping,
    },
    defaults: {
      run: toRecord(model.docDefaults?.run),
      paragraph: model.docDefaults?.paragraph,
      resolvedRun: model.docDefaults?.resolvedRun,
    },
    styles,
    sample: sampleRun ? { text: SAMPLE_TEXT, styleId: sampleRun.styleId, effective: sampleRun.styles.effective } : null,
  };
}

function editGuide(guide: Guide): void {
  guide.defaults.run = { ...guide.defaults.run, fontSize: 12 };
  guide.defaults.changed = true;

  const clause = guide.styles.find((style) => style.id === 'ClauseRef');
  if (clause?.editable) {
    clause.authored.run = { ...clause.authored.run, color: { model: 'theme', theme: 'accent1' } };
    clause.changed = true;
  }

  guide.styles.push({
    id: 'GuideQuote',
    name: 'Guide Quote',
    type: 'paragraph',
    basedOn: 'Normal',
    next: null,
    metadata: { custom: true, qFormat: true },
    editable: true,
    authored: {
      paragraph: { spacing: { before: 6, after: 6 } },
      run: { italic: true, color: { model: 'theme', theme: 'accent2' } },
    },
    changed: true,
  });
}

async function writeGuide(doc: SuperDocDocument, guide: Guide): Promise<void> {
  if (guide.defaults.changed) {
    await doc.styles.apply({
      target: { scope: 'docDefaults', channel: 'run' },
      patch: { fontSize: toHalfPoints(readNumber(guide.defaults.run?.fontSize, 'fontSize')) },
    });
  }

  for (const style of guide.styles) {
    if (!style.changed) continue;
    if (!style.editable) {
      console.warn(`Skipped ${style.id}: linked styles cannot be redefined yet.`);
      continue;
    }

    await doc.styles.create({
      id: style.id,
      name: style.name,
      type: style.type,
      basedOn: style.basedOn,
      ...(style.type === 'paragraph'
        ? { next: style.next, paragraph: toParagraphPatch(style.authored.paragraph) }
        : {}),
      ...style.metadata,
      priority: style.metadata.priority ?? undefined,
      run: toRunPatch(style.authored.run),
      conflictPolicy: 'replace',
    });
  }
}

function toRunPatch(run: Props = {}): RunPatch {
  const patch: RunPatch = {};
  for (const [key, value] of Object.entries(run)) {
    if (key === 'bold' || key === 'italic') patch[key] = readBoolean(value, key);
    else if (key === 'fontSize') patch.fontSize = toHalfPoints(readNumber(value, key));
    else if (key === 'color') patch.color = toColorPatch(value);
    else if (key === 'fontFamily') {
      const font = readString(value, key);
      patch.fontFamily = { ascii: font, hAnsi: font };
    } else if (key === 'fonts') patch.fontFamily = toFontPatch(value);
    else throw new Error(`This example does not write run property "${key}".`);
  }
  return patch;
}

function toParagraphPatch(paragraph: Props = {}): ParagraphPatch {
  const patch: ParagraphPatch = {};
  for (const [key, value] of Object.entries(paragraph)) {
    if (key === 'keepWithNext') patch.keepNext = readBoolean(value, key);
    else if (key === 'spacing') {
      const spacing = toRecord(value);
      if (!spacing) throw new Error('Expected spacing to be an object.');
      const { before, after, ...rest } = spacing;
      if (Object.keys(rest).length > 0) throw new Error('This example writes spacing before and after only.');
      const beforeTwips = toTwips(before);
      const afterTwips = toTwips(after);
      patch.spacing = {
        ...(beforeTwips === undefined ? {} : { before: beforeTwips }),
        ...(afterTwips === undefined ? {} : { after: afterTwips }),
      };
    } else throw new Error(`This example does not write paragraph property "${key}".`);
  }
  return patch;
}

function toColorPatch(color: unknown): ColorPatch {
  const model = field(color, 'model');
  if (model === 'rgb') return { val: readString(field(color, 'value'), 'color.value') };
  if (model === 'auto') return { val: 'auto' };
  if (model === 'theme') {
    const tint = toHexByte(field(color, 'tint'));
    const shade = toHexByte(field(color, 'shade'));
    return {
      themeColor: readString(field(color, 'theme'), 'color.theme'),
      ...(tint === undefined ? {} : { themeTint: tint }),
      ...(shade === undefined ? {} : { themeShade: shade }),
    };
  }
  throw new Error(`This example does not write color model "${String(model)}".`);
}

function toFontPatch(fonts: unknown): FontPatch {
  const entries = toRecord(fonts);
  if (!entries) throw new Error('Expected fonts to be an object.');
  const patch: FontPatch = {};
  for (const [key, value] of Object.entries(entries)) {
    if (value === null || value === undefined) continue;
    const font = readString(value, `fonts.${key}`);
    if (key === 'csTheme') patch.cstheme = font;
    else if (isFontKey(key)) patch[key] = font;
    else throw new Error(`This example does not write font property "${key}".`);
  }
  return patch;
}

function toHalfPoints(points: number): number {
  return Math.round(points * 2);
}

function toTwips(points: unknown): number | undefined {
  return points === undefined ? undefined : Math.round(readNumber(points, 'spacing') * 20);
}

function toHexByte(byte: unknown): string | undefined {
  return byte === undefined
    ? undefined
    : readNumber(byte, 'color tint or shade').toString(16).toUpperCase().padStart(2, '0');
}

function isFontKey(key: string): key is (typeof FONT_KEYS)[number] {
  return FONT_KEYS.some((fontKey) => fontKey === key);
}

function toRecord(value: unknown): Props | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  return Object.fromEntries(Object.entries(value));
}

function field(value: unknown, key: string): unknown {
  return toRecord(value)?.[key];
}

function readNumber(value: unknown, name: string): number {
  if (typeof value !== 'number') throw new Error(`Expected ${name} to be a number.`);
  return value;
}

function readString(value: unknown, name: string): string {
  if (typeof value !== 'string') throw new Error(`Expected ${name} to be a string.`);
  return value;
}

function readBoolean(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`Expected ${name} to be a boolean.`);
  return value;
}
