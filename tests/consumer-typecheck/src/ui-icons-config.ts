import type { Config, IconId, ToolbarIconId, UIConfig } from 'superdoc';

const lucideX =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

const toolbarIcon: ToolbarIconId = 'merge-cells';
const sharedIcon: IconId = toolbarIcon;
const menuIcon: IconId = 'accept-change';

const _icons: Config = {
  selector: '#editor',
  ui: {
    icons: { close: lucideX, [sharedIcon]: lucideX, [menuIcon]: lucideX },
    toolbar: { icons: { bold: lucideX } },
  },
};

// @ts-expect-error ui.icons takes public icon ids, not internal toolbar keys.
const _internalKey: UIConfig['icons'] = { colorOption: lucideX };

// @ts-expect-error An icon override is a trusted SVG string, not a component.
const _component: UIConfig['icons'] = { close: { render: () => null } };

// @ts-expect-error Menu and dialog icons are not toolbar icon slots.
const _menuOnly: ToolbarIconId = 'accept-change';
