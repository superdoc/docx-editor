import type { Config } from 'superdoc';

const renamedBuiltInStyles: Config['translations'] = {
  en: { 'styles.heading1': 'Chapter', 'styles.listParagraph': 'List item', 'styles.tocHeading': 'Contents' },
  'pt-BR': { 'styles.heading1': 'Capítulo' },
};

const storedWordName: Config['translations'] = {
  // @ts-expect-error Built-in style labels are keyed by the style's identity, not its stored Word name.
  en: { 'styles.heading 1': 'Chapter' },
};

void [renamedBuiltInStyles, storedWordName];
