import { createElement, isValidElement, type ComponentType } from 'react';
import type { SuperDocConfig, SuperDocEditorProps } from './types';

type IconRecord = Readonly<Record<string, unknown>>;
type RenderIcon = (id: string, icon: ComponentType) => string | undefined;
type ToolbarOption = Exclude<SuperDocEditorProps['ui'], false | undefined>['toolbar'];
type RenderToStaticMarkup = typeof import('react-dom/server').renderToStaticMarkup;

const isIconComponent = (value: unknown): value is ComponentType =>
  typeof value === 'function' ||
  (typeof value === 'object' && value !== null && '$$typeof' in value && !isValidElement(value));

const hasIconComponent = (icons: IconRecord | undefined): boolean =>
  icons !== undefined && Object.values(icons).some(isIconComponent);

const keepBuiltIn = (id: string, reason: string, error?: unknown): undefined => {
  console.warn(
    `[SuperDocEditor] The "${id}" icon ${reason}; SuperDoc keeps its built-in icon.`,
    ...(error ? [error] : []),
  );
  return undefined;
};

let renderScope = 0;

const iconRenderer =
  (renderToStaticMarkup: RenderToStaticMarkup, scope: number): RenderIcon =>
  (id, icon) => {
    try {
      const markup = renderToStaticMarkup(createElement(icon), { identifierPrefix: `sd-icon-${scope}-${id}-` });
      return /<svg[\s>]/i.test(markup) ? markup : keepBuiltIn(id, 'component rendered no <svg>');
    } catch (error) {
      return keepBuiltIn(id, 'component failed to render', error);
    }
  };

const renderIcon = (id: string, icon: unknown, render: RenderIcon): unknown => {
  if (isValidElement(icon)) return keepBuiltIn(id, 'is a React element; pass the component (Bold), not <Bold />');
  return isIconComponent(icon) ? render(id, icon) : icon;
};

const renderIcons = (icons: IconRecord, render: RenderIcon): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(icons)
      .map(([id, icon]) => [id, renderIcon(id, icon, render)])
      .filter((entry) => entry[1] !== undefined),
  );

const svgIcons = (icons: IconRecord, render: RenderIcon): Record<string, string> =>
  Object.fromEntries(
    Object.entries(renderIcons(icons, render)).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );

const renderToolbar = (toolbar: ToolbarOption, render: RenderIcon) => {
  if (typeof toolbar !== 'object') return toolbar;
  const { icons, ...options } = toolbar;
  return icons === undefined ? options : { ...options, icons: renderIcons(icons, render) };
};

export async function renderIconComponents(ui: SuperDocEditorProps['ui']): Promise<SuperDocConfig['ui']> {
  if (!ui) return ui;
  const { icons, toolbar, ...rest } = ui;
  const toolbarIcons = typeof toolbar === 'object' ? toolbar.icons : undefined;
  const server =
    hasIconComponent(icons) || hasIconComponent(toolbarIcons) ? await import('react-dom/server') : undefined;
  const render: RenderIcon = server ? iconRenderer(server.renderToStaticMarkup, ++renderScope) : () => undefined;
  return {
    ...rest,
    ...(icons !== undefined ? { icons: svgIcons(icons, render) } : {}),
    ...(toolbar !== undefined ? { toolbar: renderToolbar(toolbar, render) } : {}),
  };
}
