import themeTokenIndex from '@/generated/theme-token-index.json';

export type ThemeToken = {
  name: string;
  family: string;
  default: string | null;
  replacedBy: string | null;
  read: boolean;
};

export type ThemeTokenFamily = { family: string; label: string; tokens: readonly ThemeToken[] };

const familyLabels: Record<string, string> = {
  ui: 'UI chrome',
  color: 'Color palette',
  'font-size': 'Font sizes',
  radius: 'Corner radii',
  comments: 'Comment highlights',
  'tracked-changes': 'Tracked changes',
  'content-controls': 'Content controls',
  proofing: 'Proofing',
  formatting: 'Formatting marks',
  layout: 'Page layout',
  other: 'Other and legacy names',
};

export function deprecationStatus(token: ThemeToken) {
  return token.read ? 'Deprecated, still honored.' : 'Deprecated alias you can read; setting it changes nothing.';
}

export const noDeclaredDefault = 'Not declared; each component supplies its own fallback';

export const themeTokens: readonly ThemeToken[] = themeTokenIndex.map((token) => {
  if (!(token.family in familyLabels)) throw new Error(`Unlabeled theme token family: ${token.family}`);
  if (token.deprecated && !token.deprecated.replacedBy)
    throw new Error(`Deprecated theme token without a replacement: ${token.name}`);
  return {
    name: token.name,
    family: token.family,
    default: token.default,
    replacedBy: token.deprecated?.replacedBy ?? null,
    read: token.readBy.length > 0,
  };
});

export const themeTokenFamilies: readonly ThemeTokenFamily[] = Object.entries(familyLabels)
  .map(([family, label]) => ({ family, label, tokens: themeTokens.filter((token) => token.family === family) }))
  .filter(({ tokens }) => tokens.length > 0);

function markdownCode(text: string) {
  return `\`${text.replace(/\|/g, '\\|')}\``;
}

function markdownRow(token: ThemeToken) {
  const fallback = token.default === null ? noDeclaredDefault : markdownCode(token.default);
  const note = token.replacedBy ? `${deprecationStatus(token)} Use ${markdownCode(token.replacedBy)}.` : '';
  return `| ${markdownCode(token.name)} | ${fallback} | ${note} |`;
}

export function renderThemeTokenReferenceMarkdown() {
  const sections = themeTokenFamilies.map(({ label, tokens }) =>
    [`### ${label}`, '', '| Variable | Default | Notes |', '| --- | --- | --- |', ...tokens.map(markdownRow), ''].join(
      '\n',
    ),
  );
  return [`> **Reference: ${themeTokens.length} SuperDoc CSS variables, grouped by family**`, '', ...sections].join(
    '\n',
  );
}
