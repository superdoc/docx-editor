import generatedStylingHooks from '@/generated/styling-hooks.json';
import { deprecationStatus, themeTokens, type ThemeToken } from './theme-token-reference';

export const stylingHookAreaLabels = {
  toolbar: 'Toolbar',
  comments: 'Comments',
  dialogs: 'Dialogs',
  popovers: 'Popovers',
  pickers: 'Pickers',
  menus: 'Menus',
  'on-page': 'Overlays and on-page controls',
  parts: 'Shared form and layout parts',
  containers: 'Dialog and floating containers',
  'pdf-viewer': 'PDF viewer',
  whiteboard: 'Whiteboard',
  'app-shell': 'App shell',
} as const;

export type StylingHookArea = keyof typeof stylingHookAreaLabels;

export type StylingHookComponent = {
  component: string;
  area: StylingHookArea;
  root: string[];
  parts: string[];
  variables: string[];
};

export type DeprecatedClass = { name: string; replacement: string; area: StylingHookArea };

export type StylingHooks = { components: StylingHookComponent[]; deprecatedClasses: DeprecatedClass[] };

const stylingHookAreas = Object.keys(stylingHookAreaLabels);

function isStylingHookArea(value: string): value is StylingHookArea {
  return stylingHookAreas.includes(value);
}

function area(value: string): StylingHookArea {
  if (!isStylingHookArea(value)) throw new Error(`Unlabeled styling hook area: ${value}`);
  return value;
}

export const stylingHooks: StylingHooks = {
  components: generatedStylingHooks.components.map((entry) => ({ ...entry, area: area(entry.area) })),
  deprecatedClasses: generatedStylingHooks.deprecatedClasses.map((entry) => ({ ...entry, area: area(entry.area) })),
};

export type StylingHookSection = { area: StylingHookArea; label: string; components: StylingHookComponent[] };

export function stylingHookSectionsOf(hooks: StylingHooks): StylingHookSection[] {
  return Object.entries(stylingHookAreaLabels)
    .map(([key, label]) => ({
      area: area(key),
      label,
      components: hooks.components.filter((entry) => entry.area === key && entry.root.length + entry.parts.length > 0),
    }))
    .filter(({ components }) => components.length > 0);
}

export const stylingHookSections: readonly StylingHookSection[] = stylingHookSectionsOf(stylingHooks);

export const deprecatedTokens: readonly ThemeToken[] = themeTokens.filter((token) => token.replacedBy !== null);

export { deprecationStatus };

function code(text: string) {
  return `\`${text.replace(/\|/g, '\\|')}\``;
}

const codeList = (items: readonly string[]) => (items.length ? items.map(code).join(', ') : '—');

export function renderStylingHooksMarkdown(hooks: StylingHooks = stylingHooks) {
  const sections = stylingHookSectionsOf(hooks).map(({ label, components }) =>
    [
      `### ${label}`,
      '',
      '| Component | Root | Parts | Variables |',
      '| --- | --- | --- | --- |',
      ...components.map(
        (entry) =>
          `| ${entry.component} | ${codeList(entry.root)} | ${codeList(entry.parts)} | ${codeList(entry.variables)} |`,
      ),
      '',
    ].join('\n'),
  );
  return sections.join('\n');
}

export function renderDeprecatedClassesMarkdown(hooks: StylingHooks = stylingHooks) {
  return [
    '| Deprecated class | Use instead | Area |',
    '| --- | --- | --- |',
    ...hooks.deprecatedClasses.map(
      ({ name, replacement, area }) => `| ${code(name)} | ${code(replacement)} | ${stylingHookAreaLabels[area]} |`,
    ),
    '',
  ].join('\n');
}

export function renderDeprecatedTokensMarkdown(tokens: readonly ThemeToken[] = deprecatedTokens) {
  return [
    '| Deprecated variable | Use instead | Notes |',
    '| --- | --- | --- |',
    ...tokens.map((token) => `| ${code(token.name)} | ${code(token.replacedBy ?? '')} | ${deprecationStatus(token)} |`),
    '',
  ].join('\n');
}
