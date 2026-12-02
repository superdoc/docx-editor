import type {
  CommentInteractionConfig,
  CommentsConfig,
  CommentsLayout,
  CommentsResponsiveConfig,
  ContentControlsConfig,
  Config,
  FindReplaceConfig,
  SearchConfig,
} from 'superdoc';

const _comments: Config = {
  selector: '#editor',
  ui: {
    comments: {
      layout: 'auto',
      responsive: {
        target: '#doc',
        breakpoint: 720,
      },
    },
  },
};

const _typoComments: Config = {
  selector: '#editor',
  // @ts-expect-error `layuot` is not a comments UI option.
  ui: { comments: { layuot: 'inline' } },
};

const _search: Config = {
  selector: '#editor',
  ui: {
    search: {
      replaceControls: false,
      includeTrackedDeletions: true,
      strings: {
        findPlaceholder: 'Find',
        findAriaLabel: 'Find text',
        replacePlaceholder: 'Replace',
        replaceAriaLabel: 'Replace text',
        noResults: 'No matches',
        previousMatchTitle: 'Previous result',
        previousMatchAriaLabel: 'Previous result',
        nextMatchTitle: 'Next result',
        nextMatchAriaLabel: 'Next result',
        closeTitle: 'Close search',
        closeAriaLabel: 'Close search',
        replace: 'Replace',
        replaceAll: 'Replace all',
        toggleReplaceTitle: 'Toggle replace',
        toggleReplaceAriaLabel: 'Toggle replace',
        matchCase: 'Aa',
        matchCaseAriaLabel: 'Match case',
        ignoreDiacritics: 'ä≡a',
        ignoreDiacriticsAriaLabel: 'Ignore diacritics',
        regex: '.*',
        regexAriaLabel: 'Use regular expression',
        invalidPattern: 'Invalid pattern',
      },
    },
  },
};

const _searchFloating: Config = {
  selector: '#editor',
  ui: {
    search: {
      floating: {
        placement: 'bottom-center',
        maxWidth: 480,
        autoFocus: false,
        closeOnOutsidePointerDown: true,
      },
    },
  },
};

const _contentControls: Config = {
  selector: '#editor',
  ui: { contentControls: { chrome: 'none' } },
};

const _sentinels: Config = {
  selector: '#editor',
  ui: { comments: false, search: true, contentControls: false },
};

const _typoSearch: Config = {
  selector: '#editor',
  // @ts-expect-error `totallyInvented` is not a find/replace option (#1094).
  ui: { search: { totallyInvented: true } },
};

const _typoChrome: Config = {
  selector: '#editor',
  // @ts-expect-error `chromee` is not a content-control option (#1094).
  ui: { contentControls: { chromee: 'none' } },
};

const _badDisplayMode: Config = {
  selector: '#editor',
  // @ts-expect-error 'sidebarr' is not one of the three layouts.
  ui: { comments: { layout: 'sidebarr' } },
};

const _policyReadOnly: Config = {
  selector: '#editor',
  // @ts-expect-error `readOnly` is policy; set it on `interaction.comments`.
  ui: { comments: { readOnly: true } },
};

const _policyAllowResolve: Config = {
  selector: '#editor',
  // @ts-expect-error `allowResolve` is policy; set it on `interaction.comments`.
  ui: { comments: { allowResolve: false } },
};

const _policyLevel: Config = {
  selector: '#editor',
  // @ts-expect-error `level` is policy; set it on `interaction.comments`.
  ui: { comments: { level: 'read' } },
};

const _policyResolver: Config = {
  selector: '#editor',
  // @ts-expect-error `permissionResolver` is collaboration wiring; it has no
  ui: { comments: { permissionResolver: () => true } },
};

const _deprecatedPresentation: Config = {
  selector: '#editor',
  ui: {
    comments: {
      displayMode: 'inline',
      compactMeasurementSelector: '#doc',
      compactBreakpointPx: 720,
      highlightHoverColor: '#eef',
      highlightColors: { internal: '#fee', activeExternal: '#eff' },
      highlightOpacity: { active: 0.4, inactive: 0.2 },
      trackChangeHighlightColors: { insertBorder: '#0a0' },
      trackChangeActiveHighlightColors: { deleteBackground: '#fdd' },
    },
  },
};

const _legacyPolicy: Config = {
  selector: '#editor',
  modules: { comments: { readOnly: true, allowResolve: false, permissionResolver: () => true } },
};

const _interactionPolicy: Config = {
  selector: '#editor',
  interaction: { comments: { readOnly: true, allowResolve: false } },
};

const _topLevelResolver: Config = {
  selector: '#editor',
  permissionResolver: () => true,
};

const _badChrome: Config = {
  selector: '#editor',
  // @ts-expect-error 'outline' is not a chrome style the painter accepts.
  ui: { contentControls: { chrome: 'outline' } },
};

const _namedComments: CommentsConfig = { layout: 'auto' };
const _namedLayout: CommentsLayout = 'inline';
const _namedResponsive: CommentsResponsiveConfig = { target: document.body, breakpoint: 900 };
const _namedInteraction: CommentInteractionConfig = { level: 'write' };
const _namedChrome: ContentControlsConfig = { chrome: 'default' };
const _namedSearch: SearchConfig = { strings: { findPlaceholder: 'Find' } };
const _legacyNamedSearch: FindReplaceConfig = { findPlaceholder: 'Find' };

export {
  _comments,
  _typoComments,
  _search,
  _searchFloating,
  _contentControls,
  _sentinels,
  _typoSearch,
  _typoChrome,
  _badDisplayMode,
  _badChrome,
  _policyReadOnly,
  _policyAllowResolve,
  _policyLevel,
  _policyResolver,
  _deprecatedPresentation,
  _legacyPolicy,
  _interactionPolicy,
  _topLevelResolver,
  _namedComments,
  _namedLayout,
  _namedResponsive,
  _namedInteraction,
  _namedChrome,
  _namedSearch,
  _legacyNamedSearch,
};
