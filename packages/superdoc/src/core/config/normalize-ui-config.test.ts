import { describe, expect, it } from 'vite-plus/test';
import { BUILT_IN_SURFACES, normalizeUiConfig } from './normalize-ui-config.js';

describe('normalizeUiConfig', () => {
  it('normalizes comments layout control placement and labels', () => {
    const options = normalizeUiConfig({
      ui: {
        toolbar: {
          items: { right: ['comments-layout'] },
          includeItems: ['comments-layout'],
          strings: { 'comments-layout': 'Review layout', 'comments-layout-auto': 'Automatic' },
        },
      },
    }).toolbar.options;
    expect(options.groups).toEqual({ right: ['commentsLayout'] });
    expect(options.showCommentsLayoutButton).toBe(true);
    expect(options.texts.commentsLayout).toBe('Review layout');
    expect(options.texts.commentsLayoutAuto).toBe('Automatic');
    expect(normalizeUiConfig({ ui: { toolbar: true } }).toolbar.options.showCommentsLayoutButton).toBe(false);
  });

  it('normalizes opt-in Watermark composition, icon and text overrides', () => {
    const options = normalizeUiConfig({
      ui: {
        toolbar: {
          items: { right: ['watermark'] },
          includeItems: ['watermark'],
          icons: { watermark: '<svg />' },
          strings: { watermark: 'Document watermark' },
        },
      },
    }).toolbar.options;
    expect(options.showWatermarkButton).toBe(true);
    expect(options.groups).toEqual({ right: ['watermark'] });
    expect(options.icons.watermark).toBe('<svg />');
    expect(options.texts.watermark).toBe('Document watermark');
    expect(
      normalizeUiConfig({ ui: { toolbar: { includeItems: ['watermark'] } } }).toolbar.options.showWatermarkButton,
    ).toBe(true);
    expect(normalizeUiConfig({ ui: { toolbar: true } }).toolbar.options.showWatermarkButton).toBe(false);
  });
  it('normalizes opt-in Page number composition, icon and text overrides', () => {
    const options = normalizeUiConfig({
      ui: {
        toolbar: {
          items: { right: ['page-number'] },
          icons: { 'page-number': '<svg />' },
          strings: { 'page-number': 'Insert page number' },
        },
      },
    }).toolbar.options;
    expect(options.showPageNumberButton).toBe(true);
    expect(options.groups).toEqual({ right: ['pageNumber'] });
    expect(options.icons.pageNumber).toBe('<svg />');
    expect(options.texts.pageNumber).toBe('Insert page number');
    const included = normalizeUiConfig({ ui: { toolbar: { includeItems: ['page-number'] } } }).toolbar.options;
    expect(included.showPageNumberButton).toBe(true);
    expect(normalizeUiConfig({ ui: { toolbar: true } }).toolbar.options.showPageNumberButton).toBe(false);
    expect(
      normalizeUiConfig({ ui: { toolbar: { includeItems: ['page-number'], excludeItems: ['page-number'] } } }).toolbar
        .options.excludeItems,
    ).toEqual(['pageNumber']);
  });

  it('places an included Page number in the center region of an explicit composition', () => {
    const options = normalizeUiConfig({
      ui: { toolbar: { items: { center: ['bold'] }, includeItems: ['page-number'] } },
    }).toolbar.options;
    expect(options.groups).toEqual({ center: ['bold', 'pageNumber'] });
  });

  describe('omitted ui preserves the historical profile', () => {
    it('renders comments, the context menu, and content-control chrome', () => {
      const ui = normalizeUiConfig({});

      expect(ui.enabled).toBe(true);
      expect(ui.comments.enabled).toBe(true);
      expect(ui.contextMenu.enabled).toBe(true);
      expect(ui.contentControls.enabled).toBe(true);
      expect(ui.comments.highlights).toBe(true);
    });

    it('draws the loading overlay', () => {
      expect(normalizeUiConfig({}).loading.enabled).toBe(true);
    });

    it('leaves the opt-in surfaces off', () => {
      const ui = normalizeUiConfig({});

      expect(ui.search.enabled).toBe(false);
      expect(ui.linkPopover.enabled).toBe(false);
      expect(ui.ruler.enabled).toBe(false);
    });

    it('keeps the toolbar mountable but without a target', () => {
      const ui = normalizeUiConfig({});

      expect(ui.toolbar.enabled).toBe(true);
      expect(ui.toolbar.container).toBeNull();
    });
  });

  describe('ui: false', () => {
    it('disables every built-in surface', () => {
      const ui = normalizeUiConfig({ ui: false });

      expect(ui.enabled).toBe(false);
      for (const surface of BUILT_IN_SURFACES) {
        expect(ui[surface].enabled, `${surface} should be disabled`).toBe(false);
      }
    });

    it('turns the loading overlay off through either spelling', () => {
      expect(normalizeUiConfig({ ui: false }).loading.enabled).toBe(false);
      expect(normalizeUiConfig({ ui: { loading: false } }).loading.enabled).toBe(false);
      expect(normalizeUiConfig({ ui: { comments: false } }).loading.enabled).toBe(true);
      expect(normalizeUiConfig({ ui: { loading: true } }).loading.enabled).toBe(true);
    });

    it('reports no toolbar container or options', () => {
      const ui = normalizeUiConfig({ ui: false, toolbar: '#bar', toolbarIcons: { bold: 'B' } });

      expect(ui.toolbar.container).toBeNull();
      expect(ui.toolbar.options).toEqual({});
    });

    it('reports no ruler mount target either', () => {
      expect(normalizeUiConfig({ ui: false, rulerContainer: '#r' }).ruler.container).toBeNull();
      expect(normalizeUiConfig({ ui: { ruler: false }, rulerContainer: '#r' }).ruler.container).toBeNull();
    });

    it('wins over legacy fields that would otherwise enable a surface', () => {
      const ui = normalizeUiConfig({
        ui: false,
        toolbar: '#toolbar',
        rulers: true,
        modules: {
          surfaces: { findReplace: true },
          links: { popoverResolver: () => null },
        },
      });

      expect(ui.toolbar.enabled).toBe(false);
      expect(ui.ruler.enabled).toBe(false);
      expect(ui.search.enabled).toBe(false);
      expect(ui.linkPopover.enabled).toBe(false);
    });
  });

  describe('ui.comments panel and highlights', () => {
    it('comments: false hides the panel and keeps the highlights', () => {
      const ui = normalizeUiConfig({ ui: { comments: false } });

      expect(ui.comments.enabled).toBe(false);
      expect(ui.comments.highlights).toBe(true);
    });

    it('ui: false keeps the comment highlights', () => {
      expect(normalizeUiConfig({ ui: false }).comments.highlights).toBe(true);
    });

    it('panel: false is the same as comments: false', () => {
      const ui = normalizeUiConfig({ ui: { comments: { panel: false, layout: 'auto' } } });

      expect(ui.comments.enabled).toBe(false);
      expect(ui.comments.highlights).toBe(true);
      expect(ui.comments.options).toEqual({ layout: 'auto' });
    });

    it('highlights: false turns off only the highlights', () => {
      const ui = normalizeUiConfig({ ui: { comments: { highlights: false } } });

      expect(ui.comments.enabled).toBe(true);
      expect(ui.comments.highlights).toBe(false);
      expect(ui.comments.options).toEqual({});
    });

    it('places Resolve in the card header unless resolvePlacement is menu', () => {
      const placement = (comments: unknown) => normalizeUiConfig({ ui: { comments } }).comments.resolvePlacement;

      expect(normalizeUiConfig({}).comments.resolvePlacement).toBe('header');
      expect(placement({ resolvePlacement: 'header' })).toBe('header');
      expect(placement({ resolvePlacement: 'menu' })).toBe('menu');
      expect(placement({ resolvePlacement: 'sidebar' })).toBe('header');
      expect(placement(true)).toBe('header');
    });

    it('panel: false and highlights: false turn off both', () => {
      const ui = normalizeUiConfig({ ui: { comments: { panel: false, highlights: false } } });

      expect(ui.comments.enabled).toBe(false);
      expect(ui.comments.highlights).toBe(false);
    });
  });

  describe('selective ui', () => {
    it('disables one surface without touching its siblings', () => {
      const ui = normalizeUiConfig({ ui: { comments: false } });

      expect(ui.comments.enabled).toBe(false);
      expect(ui.contextMenu.enabled).toBe(true);
      expect(ui.contentControls.enabled).toBe(true);
    });

    it('enables an opt-in surface without enabling the others', () => {
      const ui = normalizeUiConfig({ ui: { search: true } });

      expect(ui.search.enabled).toBe(true);
      expect(ui.linkPopover.enabled).toBe(false);
      expect(ui.ruler.enabled).toBe(false);
    });

    it('treats an options object as opting in', () => {
      const ui = normalizeUiConfig({ ui: { toolbar: { container: '#bar' } } });

      expect(ui.toolbar.enabled).toBe(true);
      expect(ui.toolbar.container).toBe('#bar');
    });

    it('accepts an element as a toolbar container', () => {
      const element = { nodeType: 1 };
      const ui = normalizeUiConfig({ ui: { toolbar: { container: element } } });

      expect(ui.toolbar.container).toBe(element);
    });
  });

  describe('canonical toolbar options', () => {
    it('maps the public names to the existing toolbar runtime', () => {
      const onSelect = () => 'saved';
      const options = normalizeUiConfig({
        ui: {
          toolbar: {
            items: {
              left: ['undo', 'redo'],
              center: ['font-family', 'bold', 'document-mode', 'table-of-contents'],
            },
            excludeItems: ['table-actions'],
            includeItems: ['formatting-marks'],
            icons: { 'text-color': '<svg />' },
            strings: { 'document-mode-editing': 'Write' },
            overflow: 'visible',
            responsiveTo: 'container',
            fontOptions: [{ value: 'Inter', label: 'Inter', previewFamily: 'Inter, sans-serif' }],
            customItems: [
              {
                type: 'button',
                id: 'save',
                label: 'Save',
                region: 'right',
                size: 'compact',
                onSelect,
              },
            ],
          },
        },
      }).toolbar.options;

      expect(options.groups).toEqual({
        left: ['undo', 'redo'],
        center: ['fontFamily', 'bold', 'documentMode', 'tableOfContents'],
        right: ['formattingMarks'],
      });
      expect(options.excludeItems).toEqual(['tableActions']);
      expect(options.icons).toEqual({ color: '<svg />' });
      expect(options.texts).toEqual({ documentEditingMode: 'Write' });
      expect(options.hideButtons).toBe(false);
      expect(options.responsiveToContainer).toBe(true);
      expect(options.fonts).toEqual([
        { key: 'Inter', value: 'Inter', label: 'Inter', props: { style: { fontFamily: 'Inter, sans-serif' } } },
      ]);
      expect(options.showFormattingMarksButton).toBe(true);
      expect(options.showTableOfContentsButton).toBe(true);
      expect(options.customButtons[0]).toMatchObject({
        type: 'button',
        name: 'save',
        label: 'Save',
        defaultLabel: 'Save',
        group: 'right',
        isNarrow: true,
        isWide: false,
        layoutWidth: 32,
        style: { width: '30px' },
      });
      expect(options.customButtons[0]).not.toHaveProperty('id');
      expect(options.customButtons[0]).not.toHaveProperty('onSelect');

      const context = { item: {}, argument: 42, option: { id: 'row' }, documentMode: 'editing' };
      expect(options.customButtons[0].command(context)).toBe('saved');
    });

    it('keeps font labels separate from the values written to the document', () => {
      const options = normalizeUiConfig({
        ui: {
          toolbar: {
            fontOptions: [{ value: 'Arial', label: 'Corporate Sans', previewFamily: 'Arial, sans-serif' }],
          },
        },
      }).toolbar.options;

      expect(options.fonts).toEqual([
        {
          key: 'Arial',
          value: 'Arial',
          label: 'Corporate Sans',
          props: { style: { fontFamily: 'Arial, sans-serif' } },
        },
      ]);
    });

    it('places included controls in their built-in regions for an explicit item layout', () => {
      const options = normalizeUiConfig({
        ui: {
          toolbar: {
            items: { left: ['undo'], center: ['table-of-contents'] },
            includeItems: ['table-of-contents', 'formatting-marks'],
          },
        },
      }).toolbar.options;

      expect(options.groups).toEqual({
        left: ['undo'],
        center: ['tableOfContents'],
        right: ['formattingMarks'],
      });
      expect(options.showFormattingMarksButton).toBe(true);
      expect(options.showTableOfContentsButton).toBe(true);
    });

    it('applies canonical additions to a legacy item layout during migration', () => {
      const options = normalizeUiConfig({
        ui: {
          toolbar: {
            includeItems: ['table-of-contents'],
            customItems: [{ type: 'button', id: 'save', label: 'Save', region: 'right', onSelect: () => {} }],
          },
        },
        modules: { toolbar: { groups: { left: ['undo'], center: ['tableOfContents'] } } },
      }).toolbar.options;

      expect(options.groups).toEqual({
        left: ['undo'],
        center: ['tableOfContents'],
        right: [],
      });
      expect(options.customButtons[0]).toMatchObject({ name: 'save', group: 'right' });
    });

    it('lets canonical items replace deprecated group selection', () => {
      const options = normalizeUiConfig({
        ui: { toolbar: { items: { center: ['bold'], right: ['document-mode'] } } },
        modules: { toolbar: { groups: ['left'] } },
        toolbarGroups: ['left'],
      }).toolbar.options;

      expect(options.groups).toEqual({ center: ['bold'], right: ['documentMode'] });
      expect(options.toolbarGroups).toEqual(['center', 'right']);
    });

    it('treats an empty items map as an empty allowlist', () => {
      const options = normalizeUiConfig({ ui: { toolbar: { items: {} } } }).toolbar.options;

      expect(options.groups).toEqual({ center: [] });
      expect(options.toolbarGroups).toEqual(['center']);
    });

    it('maps dropdown values into the current selection contract', () => {
      const onSelect = (context) => context;
      const [item] = normalizeUiConfig({
        ui: {
          toolbar: {
            customItems: [
              {
                type: 'dropdown',
                id: 'status',
                label: 'Status',
                options: [
                  { id: 'draft', label: 'Draft' },
                  { id: 'approved', label: 'Approved', value: 2 },
                ],
                onSelect,
              },
            ],
          },
        },
      }).toolbar.options.customButtons;

      expect(item).toMatchObject({
        name: 'status',
        defaultLabel: 'Status',
        dropdownValueKey: 'value',
        options: [
          { id: 'draft', label: 'Draft', key: 'draft', value: 'draft' },
          { id: 'approved', label: 'Approved', key: 2, value: 2 },
        ],
      });

      expect(item.command({ item: {}, argument: 2, option: item.options[1], documentMode: 'editing' })).toMatchObject({
        value: 2,
        option: { id: 'approved' },
        documentMode: 'editing',
      });
      expect(item.attributes.ariaLabel).toBe('Status');
    });

    it('keeps an explicit custom-item accessible name', () => {
      const [item] = normalizeUiConfig({
        ui: {
          toolbar: {
            customItems: [
              {
                type: 'dropdown',
                id: 'status',
                label: 'Status',
                attributes: { ariaLabel: 'Review status' },
                options: [{ id: 'draft', label: 'Draft' }],
                onSelect: () => {},
              },
            ],
          },
        },
      }).toolbar.options.customButtons;

      expect(item.attributes.ariaLabel).toBe('Review status');
    });

    it('prefers canonical names when deprecated names are also present', () => {
      const options = normalizeUiConfig({
        ui: {
          toolbar: {
            items: { center: ['bold'] },
            groups: { center: ['italic'] },
            icons: { color: 'deprecated', 'text-color': 'canonical' },
            strings: { bold: 'Strong' },
            texts: { bold: 'Legacy' },
            overflow: 'menu',
            hideButtons: false,
            responsiveTo: 'viewport',
            responsiveToContainer: true,
            includeItems: [],
            showFormattingMarksButton: true,
            showTableOfContentsButton: true,
          },
        },
      }).toolbar.options;

      expect(options.groups).toEqual({ center: ['bold'] });
      expect(options.icons.color).toBe('canonical');
      expect(options.texts.bold).toBe('Strong');
      expect(options.hideButtons).toBe(true);
      expect(options.responsiveToContainer).toBe(false);
      expect(options.showFormattingMarksButton).toBe(false);
      expect(options.showTableOfContentsButton).toBe(false);
    });

    it('keeps deprecated toolbar names operational', () => {
      const options = normalizeUiConfig({
        ui: {
          toolbar: {
            groups: { center: ['fontFamily'] },
            texts: { documentEditingMode: 'Write' },
            hideButtons: false,
            responsiveToContainer: true,
            fonts: [{ key: 'Inter', label: 'Inter' }],
            customButtons: [{ type: 'button', name: 'save', icon: '<svg />' }],
            showFormattingMarksButton: true,
            showTableOfContentsButton: true,
          },
        },
      }).toolbar.options;

      expect(options).toMatchObject({
        groups: { center: ['fontFamily'] },
        texts: { documentEditingMode: 'Write' },
        hideButtons: false,
        responsiveToContainer: true,
        fonts: [{ key: 'Inter', label: 'Inter' }],
        customButtons: [{ type: 'button', name: 'save', icon: '<svg />' }],
        showFormattingMarksButton: true,
        showTableOfContentsButton: true,
      });
    });
  });

  describe('legacy input', () => {
    it('honors modules.comments: false', () => {
      expect(normalizeUiConfig({ modules: { comments: false } }).comments.enabled).toBe(false);
    });

    it('honors disableContextMenu', () => {
      expect(normalizeUiConfig({ disableContextMenu: true }).contextMenu.enabled).toBe(false);
    });

    it('honors modules.contentControls.chrome: none', () => {
      const ui = normalizeUiConfig({ modules: { contentControls: { chrome: 'none' } } });

      expect(ui.contentControls.enabled).toBe(false);
    });

    it('enables search from modules.surfaces.findReplace', () => {
      expect(normalizeUiConfig({ modules: { surfaces: { findReplace: true } } }).search.enabled).toBe(true);
    });

    it('enables the ruler from the top-level flag and keeps its container', () => {
      const ui = normalizeUiConfig({ rulers: true, rulerContainer: '#ruler' });

      expect(ui.ruler.enabled).toBe(true);
      expect(ui.ruler.container).toBe('#ruler');
    });

    it('prefers the toolbar module selector over the top-level alias', () => {
      const ui = normalizeUiConfig({
        toolbar: '#top-level',
        modules: { toolbar: { selector: '#module' } },
      });

      expect(ui.toolbar.container).toBe('#module');
    });

    it('falls back to the top-level toolbar alias', () => {
      expect(normalizeUiConfig({ toolbar: '#top-level' }).toolbar.container).toBe('#top-level');
    });

    it('layers toolbar icons and texts over the top-level aliases', () => {
      const ui = normalizeUiConfig({
        toolbarIcons: { bold: 'alias-bold', italic: 'alias-italic' },
        toolbarTexts: { bold: 'Alias' },
        modules: { toolbar: { icons: { bold: 'module-bold' } } },
      });

      expect(ui.toolbar.options.icons).toEqual({ bold: 'module-bold', italic: 'alias-italic' });
      expect(ui.toolbar.options.texts).toEqual({ bold: 'Alias' });
    });

    it('reads group ordering from the top-level alias', () => {
      const ui = normalizeUiConfig({ toolbarGroups: ['left', 'center'] });

      expect(ui.toolbar.options.toolbarGroups).toEqual(['left', 'center']);
    });

    it('keeps ordering out of the composition slot', () => {
      const ui = normalizeUiConfig({ toolbar: '#toolbar', toolbarGroups: ['left', 'center', 'right'] });

      expect(ui.toolbar.options.groups).toBeUndefined();
      expect(ui.toolbar.options.toolbarGroups).toEqual(['left', 'center', 'right']);
    });

    it('routes an array passed to ui.toolbar.groups to ordering', () => {
      const ui = normalizeUiConfig({ ui: { toolbar: { groups: ['left', 'right'] } } });

      expect(ui.toolbar.options.groups).toBeUndefined();
      expect(ui.toolbar.options.toolbarGroups).toEqual(['left', 'right']);
    });

    it('keeps a legacy composition map when ui.toolbar.groups carries ordering', () => {
      const ui = normalizeUiConfig({
        ui: { toolbar: { groups: ['right'] } },
        modules: { toolbar: { groups: { right: ['bold'] } } },
      });

      expect(ui.toolbar.options.groups).toEqual({ right: ['bold'] });
      expect(ui.toolbar.options.toolbarGroups).toEqual(['right']);
    });

    it('applies an explicit ordering as a filter over the composition map', () => {
      const ui = normalizeUiConfig({
        ui: { toolbar: { groups: ['right'] } },
        modules: { toolbar: { groups: { left: ['italic'], right: ['bold'] } } },
      });

      expect(ui.toolbar.options.groups).toEqual({ right: ['bold'] });
      expect(Object.keys(ui.toolbar.options.groups)).toEqual(['right']);
      expect(ui.toolbar.options.toolbarGroups).toEqual(['right']);
    });

    it('applies a top-level selection to the composition map too', () => {
      const ui = normalizeUiConfig({
        toolbarGroups: ['right'],
        modules: { toolbar: { groups: { left: ['italic'], right: ['bold'] } } },
      });

      expect(Object.keys(ui.toolbar.options.groups)).toEqual(['right']);
    });

    it('ignores inherited names in the selection', () => {
      const ui = normalizeUiConfig({
        ui: { toolbar: { groups: ['constructor', 'right'] } },
        modules: { toolbar: { groups: { right: ['bold'] } } },
      });

      expect(Object.keys(ui.toolbar.options.groups)).toEqual(['right']);
      expect(Object.values(ui.toolbar.options.groups).every(Array.isArray)).toBe(true);
    });

    it('keeps custom groups that no selection could have named', () => {
      const defaulted = normalizeUiConfig({
        modules: { toolbar: { groups: { custom: ['bold'] } } },
        toolbarGroups: ['left', 'center', 'right'],
      });
      expect(defaulted.toolbar.options.groups).toEqual({ custom: ['bold'] });

      const selected = normalizeUiConfig({
        ui: { toolbar: { groups: ['right'] } },
        modules: { toolbar: { groups: { right: ['bold'], custom: ['italic'] } } },
      });
      expect(Object.keys(selected.toolbar.options.groups)).toEqual(['right', 'custom']);
    });

    it('routes an object passed to ui.toolbar.groups to composition', () => {
      const ui = normalizeUiConfig({
        ui: { toolbar: { groups: { center: ['bold'] } } },
        toolbarGroups: ['left', 'center'],
      });

      expect(ui.toolbar.options.groups).toEqual({ center: ['bold'] });
      expect(ui.toolbar.options.toolbarGroups).toEqual(['left', 'center']);
    });
  });

  describe('canonical search options', () => {
    it('maps canonical options to the existing Search runtime', () => {
      const ui = normalizeUiConfig({
        ui: {
          search: {
            replaceControls: false,
            includeTrackedDeletions: true,
            strings: {
              findPlaceholder: 'Find in document',
              noResults: 'No matches',
              previousMatchTitle: 'Previous result',
              replaceAll: 'Replace every match',
            },
            floating: { placement: 'bottom-right', autoFocus: false },
          },
        },
      });

      expect(ui.search.options).toEqual({
        replaceEnabled: false,
        includeDeletedText: true,
        findPlaceholder: 'Find in document',
        noResultsLabel: 'No matches',
        previousMatchLabel: 'Previous result',
        replaceAllLabel: 'Replace every match',
        floating: { placement: 'bottom-right', autoFocus: false },
      });
    });

    it('prefers canonical fields when both spellings are present', () => {
      const ui = normalizeUiConfig({
        ui: {
          search: {
            replaceControls: true,
            replaceEnabled: false,
            includeTrackedDeletions: false,
            includeDeletedText: true,
            strings: { noResults: 'No matches' },
            noResultsLabel: 'Nothing found',
          },
        },
      });

      expect(ui.search.options).toEqual({
        replaceEnabled: true,
        includeDeletedText: false,
        noResultsLabel: 'No matches',
      });
    });

    it('keeps legacy fields working while canonical ui options win by key', () => {
      const ui = normalizeUiConfig({
        modules: {
          surfaces: {
            findReplace: {
              replaceEnabled: false,
              includeDeletedText: true,
              noResultsLabel: 'Nothing found',
            },
          },
        },
        ui: {
          search: {
            replaceControls: true,
            strings: { noResults: 'No matches' },
          },
        },
      });

      expect(ui.search.options).toEqual({
        replaceEnabled: true,
        includeDeletedText: true,
        noResultsLabel: 'No matches',
      });
    });
  });

  describe('precedence between ui and legacy input', () => {
    it('lets an explicit ui.search: false beat a leftover legacy field', () => {
      const ui = normalizeUiConfig({ ui: { search: false }, modules: { surfaces: { findReplace: true } } });

      expect(ui.search.enabled).toBe(false);
    });

    it('lets an explicit ui.linkPopover: false beat a leftover resolver', () => {
      const ui = normalizeUiConfig({ ui: { linkPopover: false }, modules: { links: { popoverResolver: () => null } } });

      expect(ui.linkPopover.enabled).toBe(false);
    });

    it('lets an explicit ui.ruler: false beat rulers: true', () => {
      expect(normalizeUiConfig({ ui: { ruler: false }, rulers: true }).ruler.enabled).toBe(false);
    });

    it('treats an undefined nested option as unset rather than an override', () => {
      const undefinedOption = undefined;
      const options = normalizeUiConfig({
        ui: { toolbar: { excludeItems: undefinedOption, container: '#t' } },
        modules: { toolbar: { excludeItems: ['fontSize'] } },
      }).toolbar.options;

      expect(options.excludeItems).toEqual(['fontSize']);
    });

    it('keeps canonical excludeItems and legacy toolbarButtonsExclude distinct (SD-5050)', () => {
      const options = normalizeUiConfig({
        ui: { toolbar: { excludeItems: ['zoom'] } },
        modules: { toolbar: { toolbarButtonsExclude: ['undo'] } },
      }).toolbar.options;

      expect(options.excludeItems).toEqual(['zoom']);
      expect(options.toolbarButtonsExclude).toEqual(['undo']);
    });

    it('treats an undefined nested icon option as unset rather than an override', () => {
      const icons = normalizeUiConfig({
        ui: { toolbar: { icons: { bold: undefined } } },
        toolbarIcons: { bold: 'B' },
      }).toolbar.options.icons;

      expect(icons.bold).toBe('B');
    });

    it('separates a suppressed context menu from a legacy disable', () => {
      expect(normalizeUiConfig({}).contextMenu.suppressed).toBe(false);
      expect(normalizeUiConfig({ disableContextMenu: true }).contextMenu.suppressed).toBe(false);
      expect(normalizeUiConfig({ ui: { contextMenu: false } }).contextMenu.suppressed).toBe(true);
      expect(normalizeUiConfig({ ui: false }).contextMenu.suppressed).toBe(true);
    });

    it('separates a suppressed link popover from one with no custom resolver', () => {
      expect(normalizeUiConfig({}).linkPopover.suppressed).toBe(false);
      expect(normalizeUiConfig({ ui: { linkPopover: false } }).linkPopover.suppressed).toBe(true);
      expect(normalizeUiConfig({ ui: false }).linkPopover.suppressed).toBe(true);
    });

    it('separates a suppressed ruler from one that is merely off', () => {
      expect(normalizeUiConfig({}).ruler.suppressed).toBe(false);
      expect(normalizeUiConfig({ rulers: false }).ruler.suppressed).toBe(false);
      expect(normalizeUiConfig({ ui: { ruler: false } }).ruler.suppressed).toBe(true);
      expect(normalizeUiConfig({ ui: false }).ruler.suppressed).toBe(true);
    });

    it('lets an explicit ui.contentControls: true beat legacy chrome: none', () => {
      const ui = normalizeUiConfig({
        ui: { contentControls: true },
        modules: { contentControls: { chrome: 'none' } },
      });

      expect(ui.contentControls.enabled).toBe(true);
    });

    it('reads enabled from the ui.contentControls object form', () => {
      expect(normalizeUiConfig({ ui: { contentControls: { enabled: false } } }).contentControls).toEqual({
        enabled: false,
        options: { chrome: 'none' },
      });
      expect(normalizeUiConfig({ ui: { contentControls: {} } }).contentControls.enabled).toBe(true);
      expect(
        normalizeUiConfig({
          ui: { contentControls: { enabled: true } },
          modules: { contentControls: { chrome: 'none' } },
        }).contentControls.enabled,
      ).toBe(true);
    });

    it('keeps content-control presentations whether or not the default chrome is enabled', () => {
      const presentations = [{ match: { tagPrefix: 'fgBindingV1:' }, inlineBox: { layout: { borderWidth: 1 } } }];

      expect(normalizeUiConfig({ ui: { contentControls: { enabled: false, presentations } } }).contentControls).toEqual(
        { enabled: false, options: { chrome: 'none', presentations } },
      );
      expect(normalizeUiConfig({ ui: { contentControls: { presentations } } }).contentControls).toEqual({
        enabled: true,
        options: { presentations },
      });
    });

    it('does not pass enabled or unknown keys through as layout options', () => {
      const ui = normalizeUiConfig({ ui: { contentControls: { enabled: true, chrome: 'default', extra: 1 } } });

      expect(ui.contentControls.options).toEqual({ chrome: 'default' });
    });

    it('lets an explicit ui.comments: true beat modules.comments: false', () => {
      expect(normalizeUiConfig({ ui: { comments: true }, modules: { comments: false } }).comments.enabled).toBe(true);
    });

    it('lets an explicit ui.contextMenu: true beat disableContextMenu', () => {
      const ui = normalizeUiConfig({ ui: { contextMenu: true }, disableContextMenu: true });

      expect(ui.contextMenu.enabled).toBe(true);
    });

    it('keeps a legacy toolbar composition map when ui says nothing', () => {
      const ui = normalizeUiConfig({ modules: { toolbar: { groups: { center: ['bold'] } } } });

      expect(ui.toolbar.options.groups).toEqual({ center: ['bold'] });
    });

    it('still opts in from a legacy field when ui says nothing', () => {
      expect(normalizeUiConfig({ modules: { surfaces: { findReplace: true } } }).search.enabled).toBe(true);
      expect(normalizeUiConfig({ rulers: true }).ruler.enabled).toBe(true);
    });

    it('lets ui.comments: false override an enabling legacy block', () => {
      const ui = normalizeUiConfig({ ui: { comments: false }, modules: { comments: {} } });

      expect(ui.comments.enabled).toBe(false);
    });

    it('lets modules.comments: false win when ui says nothing about comments', () => {
      const ui = normalizeUiConfig({ ui: { search: true }, modules: { comments: false } });

      expect(ui.comments.enabled).toBe(false);
      expect(ui.search.enabled).toBe(true);
    });
  });

  describe('input tolerance', () => {
    it('accepts no argument at all', () => {
      expect(normalizeUiConfig().enabled).toBe(true);
    });

    it('ignores a non-object ui value rather than throwing', () => {
      const ui = normalizeUiConfig({ ui: true });

      expect(ui.enabled).toBe(true);
      expect(ui.search.enabled).toBe(false);
      expect(ui.comments.enabled).toBe(true);
    });
  });

  describe('ui.icons', () => {
    const svg = (name: string) => `<svg viewBox="0 0 24 24"><path d="${name}"/></svg>`;
    const normalized = (name: string) =>
      `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true" focusable="false"><path d="${name}"/></svg>`;

    it('keeps every icon for menus and dialogs and passes toolbar ids to the toolbar', () => {
      const ui = normalizeUiConfig({
        ui: { icons: { bold: svg('b'), 'text-color': svg('c'), close: svg('x'), 'merge-cells': svg('m') } },
      });
      expect(ui.icons).toEqual({
        bold: normalized('b'),
        'text-color': normalized('c'),
        close: normalized('x'),
        'merge-cells': normalized('m'),
      });
      expect(ui.toolbar.options.icons).toEqual({
        bold: normalized('b'),
        color: normalized('c'),
        mergeCells: normalized('m'),
      });
    });

    it('lets every toolbar icon source win over ui.icons for the toolbar', () => {
      const ui = normalizeUiConfig({
        ui: {
          icons: { bold: svg('global'), italic: svg('global'), undo: svg('global') },
          toolbar: { icons: { bold: 'toolbar' } },
        },
        toolbarIcons: { italic: 'legacy' },
      });
      expect(ui.toolbar.options.icons).toEqual({ bold: 'toolbar', italic: 'legacy', undo: normalized('global') });
      expect(ui.icons.bold).toBe(normalized('global'));
    });

    it('ignores internal toolbar keys and non-string values', () => {
      const ui = normalizeUiConfig({
        ui: { icons: { colorOption: svg('internal'), add: 42 } as unknown as Record<string, string> },
      });
      expect(ui.icons).toEqual({ colorOption: normalized('internal') });
      expect(ui.toolbar.options.icons).toEqual({});
    });

    it('drops icons when the built-in UI is off', () => {
      expect(normalizeUiConfig({ ui: false }).icons).toEqual({});
    });
  });
});
