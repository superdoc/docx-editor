import { h, render, toRaw, unref } from 'vue';
import type { AppContext, Component } from 'vue';

import type { SuperDocConfig, SuperDocUIConfig } from './types';

type IconRecord = Readonly<Record<string, unknown>>;
type RenderIcon = (id: string, icon: Component) => string | undefined;
type ToolbarOption = Exclude<SuperDocUIConfig, false | undefined>['toolbar'];

const isIconComponent = (value: unknown): value is Component =>
  typeof value === 'function' || (typeof value === 'object' && value !== null);

const renderIcons = (icons: IconRecord, renderIcon: RenderIcon): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(icons)
      .map(([id, value]) => {
        const icon = toRaw(unref(value));
        return [id, isIconComponent(icon) ? renderIcon(id, icon) : icon];
      })
      .filter((entry) => entry[1] !== undefined),
  );

const svgIcons = (icons: IconRecord, renderIcon: RenderIcon): Record<string, string> =>
  Object.fromEntries(
    Object.entries(renderIcons(icons, renderIcon)).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );

let renderScope = 0;

const iconContext = (appContext: AppContext | null, idPrefix: string): AppContext | null =>
  appContext && { ...appContext, config: { ...appContext.config, idPrefix } };

const iconRenderer =
  (appContext: AppContext | null, scope: number): RenderIcon =>
  (id, icon) => {
    const host = document.createElement('div');
    try {
      const vnode = h(icon);
      vnode.appContext = iconContext(appContext, `sd-icon-${scope}-${id}`);
      render(vnode, host);
      const svg = host.querySelector('svg');
      if (svg) return svg.outerHTML;
      console.warn(`[SuperDocEditor] The "${id}" icon component rendered no <svg>; SuperDoc keeps its built-in icon.`);
      return undefined;
    } catch (error) {
      console.warn(
        `[SuperDocEditor] The "${id}" icon component failed to render; SuperDoc keeps its built-in icon.`,
        error,
      );
      return undefined;
    } finally {
      render(null, host);
    }
  };

const renderToolbar = (toolbar: ToolbarOption, renderIcon: RenderIcon) => {
  if (typeof toolbar !== 'object') return toolbar;
  const { icons, ...options } = toolbar;
  return icons === undefined ? options : { ...options, icons: renderIcons(icons, renderIcon) };
};

export function renderIconComponents(ui: SuperDocUIConfig, appContext: AppContext | null): SuperDocConfig['ui'] {
  if (!ui) return ui;
  const { icons, toolbar, ...rest } = toRaw(ui);
  const renderIcon = iconRenderer(appContext, ++renderScope);
  return {
    ...rest,
    ...(icons !== undefined ? { icons: svgIcons(icons, renderIcon) } : {}),
    ...(toolbar !== undefined ? { toolbar: renderToolbar(toolbar, renderIcon) } : {}),
  };
}
