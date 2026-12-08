import { firstDefined, mergeDefined } from './merge-defined.ts';
import { normalizeCommentsUiConfig } from '../../helpers/comment-small-screen.ts';
import { TOOLBAR_ITEM_ALIASES } from '../../internal/toolbar/toolbar-item-aliases.ts';
import { isPlainObject } from '../../helpers/object-guards.ts';
import { normalizeIconOverrides } from '@superdoc/common/icons/registry';
import type { Config, Modules, ToolbarIconId, UIConfig } from '../types/index.js';

type UiConfigSource = Pick<
  Config,
  | 'ui'
  | 'modules'
  | 'toolbar'
  | 'toolbarGroups'
  | 'toolbarIcons'
  | 'toolbarTexts'
  | 'disableContextMenu'
  | 'rulers'
  | 'rulerContainer'
>;

type SurfaceContainer = string | HTMLElement | null;

type NormalizedUiConfig = {
  enabled: boolean;
  toolbar: { enabled: boolean; container: SurfaceContainer; options: Record<string, unknown> };
  comments: {
    enabled: boolean;
    highlights: boolean;
    resolvePlacement: 'header' | 'menu';
    options: Record<string, unknown>;
  };
  contextMenu: { enabled: boolean; suppressed: boolean; options: Record<string, unknown> };
  loading: { enabled: boolean };
  search: { enabled: boolean; options: Record<string, unknown> };
  linkPopover: { enabled: boolean; suppressed: boolean; options: Record<string, unknown> };
  ruler: { enabled: boolean; suppressed: boolean; container: SurfaceContainer };
  contentControls: { enabled: boolean; options: Record<string, unknown> };
  icons: Record<string, string>;
};

type LegacyToolbarOptions = Exclude<Modules['toolbar'], boolean | undefined>;

type KeyAliases = Readonly<Record<string, string>>;

type ToolbarItemSelectHandler = (context: Record<string, unknown>) => unknown;

const isUnknownArray = (value: unknown): value is readonly unknown[] => Array.isArray(value);

const isOptionsBag = <T>(value: T): value is Extract<T, object> & Record<string, unknown> => isPlainObject(value);

const hasSelectHandler = (
  item: Record<string, unknown>,
): item is Record<string, unknown> & { onSelect: ToolbarItemSelectHandler } => typeof item.onSelect === 'function';

const HISTORICAL_DEFAULTS = Object.freeze({
  toolbar: true,
  comments: true,
  contextMenu: true,
  loading: true,
  search: false,
  linkPopover: false,
  ruler: false,
  contentControls: true,
});

const DEFAULT_TOOLBAR_GROUP_IDS = Object.freeze(['left', 'center', 'right']);

const CUSTOM_TOOLBAR_ITEM_WIDTHS: Readonly<Record<string, number>> = Object.freeze({
  compact: 32,
  default: 80,
  wide: 120,
});

type BuiltInSurface = keyof typeof HISTORICAL_DEFAULTS;

type SurfaceOptions<K extends BuiltInSurface> = Partial<Extract<UIConfig[K], object>> & Record<string, unknown>;

type ToolbarSurfaceOptions = SurfaceOptions<'toolbar'>;

const isBuiltInSurface = (key: string): key is BuiltInSurface =>
  Object.prototype.hasOwnProperty.call(HISTORICAL_DEFAULTS, key);

const BUILT_IN_SURFACES = Object.freeze(Object.keys(HISTORICAL_DEFAULTS).filter(isBuiltInSurface));

function resolveSurface(ui: UIConfig | undefined, key: BuiltInSurface): boolean {
  const value = ui?.[key];
  if (value === false) return false;
  if (value === undefined) return HISTORICAL_DEFAULTS[key];
  return true;
}

function resolveOptions<K extends BuiltInSurface>(ui: UIConfig | undefined, key: K): SurfaceOptions<K> {
  const value = ui?.[key];
  return isOptionsBag(value) ? value : {};
}

const COMMENT_POLICY_FIELDS = Object.freeze(['level', 'readOnly', 'allowResolve', 'permissionResolver']);

function withoutSwitches(options: Record<string, unknown>): Record<string, unknown> {
  if (!('panel' in options) && !('highlights' in options)) return options;
  const { panel: _panel, highlights: _highlights, ...rest } = options;
  return rest;
}

function withoutCommentPolicy(options: Record<string, unknown>): Record<string, unknown> {
  if (!COMMENT_POLICY_FIELDS.some((field) => field in options)) return options;
  const presentation = { ...options };
  for (const field of COMMENT_POLICY_FIELDS) delete presentation[field];
  return presentation;
}

function normalizeContextMenuOptions(options: Record<string, unknown>): Record<string, unknown> {
  const normalized = { ...options };
  const sections = firstDefined(options.sections, options.customItems);
  const defaultItems = firstDefined(options.defaultItems, options.includeDefaultItems);

  delete normalized.customItems;
  delete normalized.includeDefaultItems;

  return mergeDefined(normalized, { sections, defaultItems });
}

const SEARCH_STRING_KEYS: KeyAliases = Object.freeze({
  findPlaceholder: 'findPlaceholder',
  findAriaLabel: 'findAriaLabel',
  replacePlaceholder: 'replacePlaceholder',
  replaceAriaLabel: 'replaceAriaLabel',
  noResults: 'noResultsLabel',
  previousMatchTitle: 'previousMatchLabel',
  previousMatchAriaLabel: 'previousMatchAriaLabel',
  nextMatchTitle: 'nextMatchLabel',
  nextMatchAriaLabel: 'nextMatchAriaLabel',
  closeTitle: 'closeLabel',
  closeAriaLabel: 'closeAriaLabel',
  replace: 'replaceLabel',
  replaceAll: 'replaceAllLabel',
  toggleReplaceTitle: 'toggleReplaceLabel',
  toggleReplaceAriaLabel: 'toggleReplaceAriaLabel',
  matchCase: 'matchCaseLabel',
  matchCaseAriaLabel: 'matchCaseAriaLabel',
  ignoreDiacritics: 'ignoreDiacriticsLabel',
  ignoreDiacriticsAriaLabel: 'ignoreDiacriticsAriaLabel',
  regex: 'regexLabel',
  regexAriaLabel: 'regexAriaLabel',
  invalidPattern: 'invalidPatternLabel',
});

function normalizeSearchStrings(strings: unknown): Record<string, unknown> {
  if (!isPlainObject(strings)) return {};
  return Object.fromEntries(
    Object.entries(strings)
      .filter(([key, value]) => SEARCH_STRING_KEYS[key] !== undefined && value !== undefined)
      .map(([key, value]) => [SEARCH_STRING_KEYS[key], value]),
  );
}

function normalizeSearchOptions(options: Record<string, unknown>): Record<string, unknown> {
  const normalized = { ...options };
  delete normalized.strings;
  delete normalized.replaceControls;
  delete normalized.includeTrackedDeletions;

  return mergeDefined(normalized, normalizeSearchStrings(options.strings), {
    replaceEnabled: firstDefined(options.replaceControls, options.replaceEnabled),
    includeDeletedText: firstDefined(options.includeTrackedDeletions, options.includeDeletedText),
  });
}

export const TOOLBAR_ICON_ALIASES: KeyAliases = Object.freeze({
  'text-color': 'color',
  'table-of-contents': 'tableOfContents',
  'page-number': 'pageNumber',
  'align-left': 'alignLeft',
  'align-right': 'alignRight',
  'align-center': 'alignCenter',
  'align-justify': 'alignJustify',
  'bullet-list': 'bulletList',
  'numbered-list': 'numberedList',
  'indent-decrease': 'indentLeft',
  'indent-increase': 'indentRight',
  'copy-format': 'copyFormat',
  'clear-formatting': 'clearFormatting',
  'track-changes-accept-selection': 'trackChangesAccept',
  'track-changes-reject-selection': 'trackChangesReject',
  'document-mode': 'documentMode',
  'document-mode-editing': 'documentEditingMode',
  'document-mode-suggesting': 'documentSuggestingMode',
  'document-mode-viewing': 'documentViewingMode',
  'highlight-color': 'highlight',
  'linked-style': 'paintbrush',
  'table-actions': 'tableActions',
  'split-cell': 'splitCell',
  'merge-cells': 'mergeCells',
  'insert-row-before': 'addRowBefore',
  'insert-row-after': 'addRowAfter',
  'insert-column-before': 'addColumnBefore',
  'insert-column-after': 'addColumnAfter',
  'delete-row': 'deleteRow',
  'delete-column': 'deleteColumn',
  'delete-table': 'deleteTable',
  'remove-borders': 'deleteBorders',
  'fix-tables': 'fixTables',
  'line-height': 'lineHeight',
  'formatting-marks': 'formattingMarks',
});

export const TOOLBAR_ICON_IDS: Readonly<Record<ToolbarIconId, true>> = Object.freeze({
  undo: true,
  redo: true,
  bold: true,
  italic: true,
  underline: true,
  strikethrough: true,
  'text-color': true,
  link: true,
  image: true,
  'table-of-contents': true,
  watermark: true,
  'page-number': true,
  'align-left': true,
  'align-right': true,
  'align-center': true,
  'align-justify': true,
  'bullet-list': true,
  'numbered-list': true,
  'indent-decrease': true,
  'indent-increase': true,
  'track-changes-accept-selection': true,
  'track-changes-reject-selection': true,
  'document-mode': true,
  'document-mode-editing': true,
  'document-mode-suggesting': true,
  'document-mode-viewing': true,
  overflow: true,
  ruler: true,
  'linked-style': true,
  'highlight-color': true,
  ai: true,
  table: true,
  'table-actions': true,
  'split-cell': true,
  'merge-cells': true,
  'insert-row-before': true,
  'insert-row-after': true,
  'insert-column-before': true,
  'insert-column-after': true,
  'delete-row': true,
  'delete-column': true,
  'delete-table': true,
  'remove-borders': true,
  'fix-tables': true,
  'line-height': true,
  search: true,
  'formatting-marks': true,
  'copy-format': true,
  'clear-formatting': true,
});

function toolbarIconsFrom(icons: Record<string, string>): Record<string, unknown> | undefined {
  const toolbarIcons = Object.entries(icons).filter(([id]) =>
    Object.prototype.hasOwnProperty.call(TOOLBAR_ICON_IDS, id),
  );
  return mapToolbarRecord(Object.fromEntries(toolbarIcons), TOOLBAR_ICON_ALIASES);
}

const TOOLBAR_STRING_ALIASES: KeyAliases = Object.freeze({
  'font-family': 'fontFamily',
  'font-size': 'fontSize',
  'highlight-color': 'highlight',
  'text-color': 'color',
  'table-of-contents': 'tableOfContents',
  'page-number': 'pageNumber',
  'table-actions': 'tableActions',
  'insert-row-before': 'addRowBefore',
  'insert-row-after': 'addRowAfter',
  'insert-column-before': 'addColumnBefore',
  'insert-column-after': 'addColumnAfter',
  'delete-row': 'deleteRow',
  'delete-column': 'deleteColumn',
  'delete-table': 'deleteTable',
  'remove-borders': 'removeBorders',
  'merge-cells': 'mergeCells',
  'split-cell': 'splitCell',
  'fix-tables': 'fixTables',
  'text-align': 'textAlign',
  'bullet-list': 'bulletList',
  'numbered-list': 'numberedList',
  'indent-decrease': 'indentLeft',
  'indent-increase': 'indentRight',
  'measurement-unit': 'measurementUnit',
  'comments-layout': 'commentsLayout',
  'comments-layout-sidebar': 'commentsLayoutSidebar',
  'comments-layout-inline': 'commentsLayoutInline',
  'comments-layout-auto': 'commentsLayoutAuto',
  'track-changes-accept-selection': 'trackChangesAccept',
  'track-changes-reject-selection': 'trackChangesReject',
  'clear-formatting': 'clearFormatting',
  'copy-format': 'copyFormat',
  'line-height': 'lineHeight',
  'linked-style-label': 'formatText',
  'formatting-marks': 'formattingMarks',
  'document-mode-editing': 'documentEditingMode',
  'document-mode-suggesting': 'documentSuggestingMode',
  'document-mode-viewing': 'documentViewingMode',
  'document-mode-editing-description': 'documentEditingModeDescription',
  'document-mode-suggesting-description': 'documentSuggestingModeDescription',
  'document-mode-viewing-description': 'documentViewingModeDescription',
  'linked-style': 'linkedStyles',
});

function mapToolbarKey<K>(key: K, aliases: KeyAliases): K | string {
  return aliases[String(key)] ?? key;
}

function mapToolbarRecord(record: unknown, aliases: KeyAliases): Record<string, unknown> | undefined {
  if (!isPlainObject(record)) return undefined;
  const entries = Object.entries(record);
  const passthroughEntries = entries.filter(([key]) => aliases[key] === undefined);
  const aliasedEntries = entries.filter(([key]) => aliases[key] !== undefined);
  return Object.fromEntries(
    [...passthroughEntries, ...aliasedEntries].map(([key, value]) => [mapToolbarKey(key, aliases), value]),
  );
}

function mapToolbarItems(items: unknown): unknown {
  if (!isUnknownArray(items)) return items;
  return items.map((item) => mapToolbarKey(item, TOOLBAR_ITEM_ALIASES));
}

function mapToolbarRegions(regions: unknown): unknown {
  if (!isPlainObject(regions)) return regions;
  return Object.fromEntries(Object.entries(regions).map(([region, items]) => [region, mapToolbarItems(items)]));
}

function addCustomItemRegions(regions: unknown, customItems: ToolbarSurfaceOptions['customItems']): unknown {
  if (!isPlainObject(regions) || !isUnknownArray(customItems)) return regions;
  const result: Record<string, unknown> = { ...regions };
  for (const item of customItems) {
    if (!isPlainObject(item)) continue;
    const region = item.region ?? 'center';
    if (result[region] === undefined) result[region] = [];
  }
  return result;
}

const TOOLBAR_OPTIONAL_ITEM_REGIONS = Object.freeze({
  watermark: 'center',
  'page-number': 'center',
  'formatting-marks': 'right',
  'comments-layout': 'right',
  'table-of-contents': 'center',
});

function addIncludedToolbarItems(regions: unknown, includeItems: ToolbarSurfaceOptions['includeItems']): unknown {
  if (!isPlainObject(regions) || !isUnknownArray(includeItems)) return regions;

  const result: Record<string, unknown> = Object.fromEntries(
    Object.entries(regions).map(([region, items]) => [region, isUnknownArray(items) ? [...items] : items]),
  );
  const configuredItems = new Set(
    Object.values(result)
      .flatMap((items) => (isUnknownArray(items) ? items : []))
      .map((item) => mapToolbarKey(item, TOOLBAR_ITEM_ALIASES)),
  );

  for (const item of includeItems) {
    const mappedItem = mapToolbarKey(item, TOOLBAR_ITEM_ALIASES);
    if (configuredItems.has(mappedItem)) continue;
    const region = TOOLBAR_OPTIONAL_ITEM_REGIONS[item];
    if (!region) continue;
    const regionItems = result[region];
    result[region] = isUnknownArray(regionItems) ? [...regionItems, item] : [item];
    configuredItems.add(mappedItem);
  }

  return result;
}

function extendToolbarRegions(
  regions: unknown,
  options: Pick<ToolbarSurfaceOptions, 'includeItems' | 'customItems'>,
): unknown {
  return addCustomItemRegions(addIncludedToolbarItems(regions, options.includeItems), options.customItems);
}

function mapToolbarFontOptions(options: ToolbarSurfaceOptions['fontOptions']): unknown {
  if (!isUnknownArray(options)) return options;
  return options.map((option) => {
    if (!isPlainObject(option)) return option;
    const { value, label, previewFamily } = option;
    return {
      key: value,
      value,
      label,
      ...(previewFamily ? { props: { style: { fontFamily: previewFamily } } } : {}),
    };
  });
}

function mapToolbarCustomItems(items: unknown): unknown {
  if (!isUnknownArray(items)) return items;
  return items.map((item) => {
    if (!isPlainObject(item) || typeof item.id !== 'string') return item;

    const size = item.size ?? 'default';
    const layoutWidth = item.type === 'separator' ? undefined : CUSTOM_TOOLBAR_ITEM_WIDTHS[String(size)];
    const style: {} | null | undefined = item.style;
    const mapped: Record<string, unknown> = {
      ...item,
      name: item.id,
      group: item.region,
      isNarrow: size === 'compact',
      isWide: size === 'wide',
      ...(layoutWidth
        ? {
            layoutWidth,
            style: { ...style, width: `${layoutWidth - 2}px` },
          }
        : {}),
    };

    if (item.label) {
      if (mapped.defaultLabel === undefined) mapped.defaultLabel = item.label;
      const attributes: { ariaLabel?: unknown } = item.attributes ?? {};
      mapped.attributes = {
        ...attributes,
        ariaLabel: attributes.ariaLabel ?? item.label,
      };
    }

    if (item.type === 'dropdown' && isUnknownArray(item.options)) {
      mapped.options = item.options.map((option) => {
        if (!isPlainObject(option)) return option;
        return {
          ...option,
          key: option.value ?? option.id,
          value: option.value ?? option.id,
        };
      });
      mapped.dropdownValueKey = 'value';
    }

    if (hasSelectHandler(item)) {
      mapped.command = ({ item: _item, argument, payload: _payload, ...context }: Record<string, unknown>) =>
        item.onSelect({ ...context, value: argument });
    }

    delete mapped.id;
    delete mapped.region;
    delete mapped.size;
    delete mapped.onSelect;
    return mapped;
  });
}

function normalizeToolbarOptions(options: ToolbarSurfaceOptions): Record<string, unknown> {
  const normalized = { ...options };
  const configuredItems = firstDefined(options.items, isPlainObject(options.groups) ? options.groups : undefined);
  const items =
    isPlainObject(options.items) && Object.keys(options.items).length === 0 ? { center: [] } : configuredItems;
  const groupedItems = extendToolbarRegions(items, options);
  const groups = groupedItems === undefined ? options.groups : mapToolbarRegions(groupedItems);
  const icons = mapToolbarRecord(options.icons, TOOLBAR_ICON_ALIASES);
  const texts = mergeDefined(
    mapToolbarRecord(options.texts, {}),
    mapToolbarRecord(options.strings, TOOLBAR_STRING_ALIASES),
  );
  const includeItems = isUnknownArray(options.includeItems) ? new Set(options.includeItems) : null;
  const itemIds: Set<unknown> = isPlainObject(items)
    ? new Set(Object.values(items).flatMap((regionItems) => (isUnknownArray(regionItems) ? regionItems : [])))
    : new Set();

  delete normalized.items;
  delete normalized.includeItems;
  delete normalized.overflow;
  delete normalized.responsiveTo;
  delete normalized.fontOptions;
  delete normalized.customItems;
  delete normalized.strings;

  return mergeDefined(normalized, {
    groups,
    excludeItems: mapToolbarItems(options.excludeItems),
    icons,
    texts,
    hideButtons: options.overflow === undefined ? options.hideButtons : options.overflow === 'menu',
    responsiveToContainer:
      options.responsiveTo === undefined ? options.responsiveToContainer : options.responsiveTo === 'container',
    fonts: options.fontOptions === undefined ? options.fonts : mapToolbarFontOptions(options.fontOptions),
    customButtons:
      options.customItems === undefined ? options.customButtons : mapToolbarCustomItems(options.customItems),
    showFormattingMarksButton:
      includeItems === null && !itemIds.has('formatting-marks')
        ? options.showFormattingMarksButton
        : itemIds.has('formatting-marks') || includeItems?.has('formatting-marks'),
    showTableOfContentsButton:
      includeItems === null && !itemIds.has('table-of-contents')
        ? options.showTableOfContentsButton
        : itemIds.has('table-of-contents') || includeItems?.has('table-of-contents'),
    showWatermarkButton: itemIds.has('watermark') || includeItems?.has('watermark') || false,
    showPageNumberButton: itemIds.has('page-number') || includeItems?.has('page-number') || false,
    showCommentsLayoutButton: itemIds.has('comments-layout') || includeItems?.has('comments-layout') || false,
  });
}

/**
 * Collapse a consumer config into the effective built-in UI profile.
 */
export function normalizeUiConfig(config: UiConfigSource = {}): NormalizedUiConfig {
  const raw = config.ui;

  const allDisabled = raw === false;
  const ui = isPlainObject(raw) ? raw : undefined;

  const enabled = (key: BuiltInSurface): boolean => !allDisabled && resolveSurface(ui, key);
  const explicit = (key: BuiltInSurface): boolean | undefined => {
    if (allDisabled) return false;
    return ui?.[key] === undefined ? undefined : resolveSurface(ui, key);
  };
  const options = <K extends BuiltInSurface>(key: K): SurfaceOptions<K> => (allDisabled ? {} : resolveOptions(ui, key));

  const rulerSuppressed = allDisabled || explicit('ruler') === false;
  const linkPopoverSuppressed = allDisabled || explicit('linkPopover') === false;
  const linkPopoverResolver = linkPopoverSuppressed
    ? undefined
    : firstDefined(options('linkPopover').popoverResolver, config.modules?.links?.popoverResolver);
  const contentControlsOptions = options('contentControls');
  const contentControlsEnabled =
    typeof contentControlsOptions.enabled === 'boolean'
      ? contentControlsOptions.enabled
      : (explicit('contentControls') ?? (!allDisabled && config.modules?.contentControls?.chrome !== 'none'));
  const contentControlPresentations = Array.isArray(contentControlsOptions.presentations)
    ? { presentations: contentControlsOptions.presentations }
    : {};
  const legacyContentControlsChrome =
    config.modules?.contentControls?.chrome === 'none' ? undefined : config.modules?.contentControls?.chrome;
  const rawToolbarOptions = options('toolbar');
  const toolbarOptions = normalizeToolbarOptions(rawToolbarOptions);
  const hasCanonicalToolbarItems = isPlainObject(rawToolbarOptions.items);
  const legacyToolbar = config.modules?.toolbar;
  const legacyToolbarOptions: LegacyToolbarOptions = isPlainObject(legacyToolbar) ? legacyToolbar : {};
  const legacyContextMenuRaw = config.modules?.contextMenu ?? config.modules?.slashMenu;
  const legacyContextMenu = isPlainObject(legacyContextMenuRaw) ? legacyContextMenuRaw : {};
  const legacySearchRaw = config.modules?.surfaces?.findReplace;
  const legacySearch = normalizeSearchOptions(isPlainObject(legacySearchRaw) ? legacySearchRaw : {});
  const icons = allDisabled ? {} : normalizeIconOverrides(ui?.icons);

  const legacyToolbarGroups = isPlainObject(legacyToolbarOptions.groups)
    ? mapToolbarRegions(extendToolbarRegions(legacyToolbarOptions.groups, rawToolbarOptions))
    : legacyToolbarOptions.groups;
  const groupCandidates = [toolbarOptions.groups, legacyToolbarGroups];
  const composedGroups = groupCandidates.find(isPlainObject);
  const orderedGroups = groupCandidates.find(isUnknownArray);

  const selectedGroups = hasCanonicalToolbarItems
    ? Object.keys(toolbarOptions.groups ?? {})
    : firstDefined(orderedGroups, legacyToolbarOptions.toolbarGroups, config.toolbarGroups);
  const selection = isUnknownArray(selectedGroups) ? selectedGroups.map(String) : null;

  const ownGroup = (map: Record<string, unknown>, group: string): boolean =>
    Object.prototype.hasOwnProperty.call(map, group);
  const projectedGroups =
    composedGroups && selection
      ? Object.fromEntries(
          [
            ...selection.filter((group) => ownGroup(composedGroups, group)),
            ...Object.keys(composedGroups).filter((group) => !DEFAULT_TOOLBAR_GROUP_IDS.includes(group)),
          ].map((group) => [group, composedGroups[group]]),
        )
      : composedGroups;

  return {
    enabled: !allDisabled,

    toolbar: {
      enabled: enabled('toolbar'),
      container: allDisabled
        ? null
        : ([rawToolbarOptions.container, legacyToolbarOptions.selector, config.toolbar].find(
            (container) => container !== undefined,
          ) ?? null),
      options: allDisabled
        ? {}
        : {
            ...mergeDefined(legacyToolbarOptions, toolbarOptions),
            groups: projectedGroups,
            toolbarGroups: selectedGroups,
            icons: mergeDefined(
              toolbarIconsFrom(icons),
              config.toolbarIcons,
              legacyToolbarOptions.icons,
              toolbarOptions.icons,
            ),
            texts: mergeDefined(config.toolbarTexts, legacyToolbarOptions.texts, toolbarOptions.texts),
          },
    },

    comments: {
      enabled:
        (explicit('comments') ?? (!allDisabled && config.modules?.comments !== false)) &&
        options('comments').panel !== false,
      highlights: options('comments').highlights !== false,
      resolvePlacement: options('comments').resolvePlacement === 'menu' ? 'menu' : 'header',
      options: allDisabled
        ? {}
        : normalizeCommentsUiConfig(withoutCommentPolicy(withoutSwitches(options('comments')))) || {},
    },

    contextMenu: {
      enabled: explicit('contextMenu') ?? (!allDisabled && config.disableContextMenu !== true),
      suppressed: allDisabled || explicit('contextMenu') === false,
      options: allDisabled
        ? {}
        : mergeDefined(
            normalizeContextMenuOptions(legacyContextMenu),
            normalizeContextMenuOptions(options('contextMenu')),
          ),
    },

    loading: {
      enabled: enabled('loading'),
    },

    search: {
      enabled: explicit('search') ?? (!allDisabled && Boolean(config.modules?.surfaces?.findReplace)),
      options: allDisabled ? {} : mergeDefined(legacySearch, normalizeSearchOptions(options('search'))),
    },

    linkPopover: {
      enabled: typeof linkPopoverResolver === 'function',
      suppressed: linkPopoverSuppressed,
      options: mergeDefined(options('linkPopover'), { popoverResolver: linkPopoverResolver }),
    },

    ruler: {
      enabled: explicit('ruler') ?? (!allDisabled && Boolean(config.rulers)),
      suppressed: rulerSuppressed,
      container: rulerSuppressed ? null : (options('ruler').container ?? config.rulerContainer ?? null),
    },

    contentControls: {
      enabled: contentControlsEnabled,
      options: contentControlsEnabled
        ? mergeDefined(
            { chrome: legacyContentControlsChrome },
            { chrome: contentControlsOptions.chrome },
            contentControlPresentations,
          )
        : { chrome: 'none', ...contentControlPresentations },
    },

    icons,
  };
}

export { BUILT_IN_SURFACES };
