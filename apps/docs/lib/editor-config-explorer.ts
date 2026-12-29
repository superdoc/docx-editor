import generatedEditorConfig from '@/generated/editor-config-reference.json';
import type { ConfigExplorerData, ConfigField, ConfigFieldExample, ConfigFieldGuide } from './config-explorer';
import { findPresentation } from './config-presentation';
import type { Config } from 'superdoc';

type ConfigFieldName = Extract<keyof Config, string>;
type ConfigGroupId = 'essentials' | 'document' | 'interface' | 'behavior' | 'integrations' | 'lifecycle' | 'advanced';

type ConfigPresentation = {
  type?: ConfigField['type'];
  kind?: ConfigField['kind'];
  description?: string;
  default?: string;
  example?: ConfigFieldExample;
  guide?: ConfigFieldGuide;
  status?: string;
};

const fieldsByGroup = {
  essentials: ['selector', 'document', 'documentMode', 'user'],
  document: [
    'viewing',
    'role',
    'allowSelectionInViewMode',
    'superdocId',
    'password',
    'documents',
    'fieldContext',
    'users',
    'colors',
    'format',
    'title',
    'jsonOverride',
    'html',
    'markdown',
  ],
  interface: [
    'ui',
    'locale',
    'translations',
    'interaction',
    'surfaces',
    'toolbar',
    'toolbarGroups',
    'toolbarIcons',
    'toolbarTexts',
    'uiDisplayFallbackFont',
    'theme',
    'appearance',
    'conversations',
    'comments',
    'rulers',
    'rulerContainer',
    'disableContextMenu',
    'keyboardShortcuts',
  ],
  behavior: [
    'fieldUpdatePolicy',
    'hyperlinks',
    'trackChanges',
    'changes',
    'isLocked',
    'lockedBy',
    'suppressDefaultDocxStyles',
    'warnOnUnsupportedContent',
    'viewOptions',
    'contained',
    'zoom',
    'measurementUnit',
  ],
  integrations: [
    'modules',
    'permissionResolver',
    'collaborationRecoveryKey',
    'editorExtensions',
    'extensions',
    'handleImageUpload',
    'cspNonce',
    'licenseKey',
    'telemetry',
    'proofing',
    'fonts',
    'workerUrls',
  ],
  lifecycle: [
    'onReady',
    'onContentError',
    'onException',
    'onEditorBeforeCreate',
    'onEditorCreate',
    'onSourceComplete',
    'onSourceSignalsComplete',
    'onTransaction',
    'onEditorDestroy',
    'onCommentsUpdate',
    'onTrackedChangeBubbleAccept',
    'onTrackedChangeBubbleReject',
    'onContentControlActiveChange',
    'onContentControlClick',
    'onAwarenessUpdate',
    'onLocked',
    'onPdfDocumentReady',
    'onSidebarToggle',
    'onCollaborationReady',
    'onCollaborationConnectionChange',
    'onCollaborationSessionChange',
    'onEditorUpdate',
    'onTrackedChangesBulkDecision',
    'onTrackedChangesRestored',
    'onCommentsListChange',
    'onPaginationUpdate',
    'onListDefinitionsChange',
    'onZoomChange',
    'onViewportChange',
    'onPageMarginsChange',
    'onUnsupportedContent',
    'onFontsResolved',
    'onPageCountKnown',
    'onFontsChanged',
  ],
  advanced: [
    'diagnostics',
    'isDev',
    'layoutEngineOptions',
    'experimental',
    'isInternal',
    'isDebug',
    'workerStartupTimeoutMs',
    'useLayoutEngine',
  ],
} satisfies Record<ConfigGroupId, readonly ConfigFieldName[]>;

const summaries = {
  diagnostics: 'Configure bounded local Interaction History for bug reports.',
  superdocId: 'Set an ID for this Editor instance.',
  selector: 'Choose the element where the Editor mounts.',
  documentMode: 'Start in editing, suggesting, or viewing mode.',
  viewing: 'Choose what comments and tracked changes viewers see.',
  allowSelectionInViewMode: 'Let viewers select text without editing.',
  role: 'Limit which document modes the current user can enter.',
  document: 'Open a document from a URL, File, Blob, or collaboration source.',
  password: 'Open an encrypted DOCX with its password.',
  documents: 'Load documents through the legacy multi-document field.',
  fieldContext: 'Provide V2 field values for one initial document; use Document.fieldContext for multiple documents.',
  fieldUpdatePolicy: 'Refresh supported unlocked V2 fields when opening a local editable document.',
  user: 'Identify the current user for collaboration, tracked changes, and change records.',
  users: 'Provide the people available for mentions.',
  colors: 'Provide awareness colors for users.',
  ui: 'Choose which built-in interface parts SuperDoc renders.',
  locale: 'Set the language of the built-in interface for this viewer.',
  translations: 'Replace individual built-in interface strings for each language.',
  interaction: 'Set what people can do through Editor interactions.',
  keyboardShortcuts: 'Disable or rebind built-in keyboard shortcuts.',
  surfaces: 'Configure dialogs and floating overlays.',
  modules: 'Configure document features that do not belong to the built-in interface.',
  permissionResolver: 'Customize client-side permission decisions.',
  toolbar: 'Choose where the built-in toolbar renders.',
  toolbarGroups: 'Choose which toolbar groups appear.',
  toolbarIcons: 'Replace icons in the built-in toolbar.',
  toolbarTexts: 'Replace text in the built-in toolbar.',
  uiDisplayFallbackFont: 'Set the font used by SuperDoc interface elements.',
  theme: 'Give this Editor its own theme class.',
  appearance: 'Use a light, dark, or system-matched interface.',
  isDev: 'Enable development behavior for this instance.',
  disablePiniaDevtools: 'Deprecated and ignored. SuperDoc no longer ships Pinia or Vue devtools.',
  layoutEngineOptions: 'Override page layout and rendering behavior.',
  experimental: 'Configure experimental Editor features.',
  onEditorBeforeCreate: 'Run code before an editor is created.',
  onEditorCreate: 'Run code after an editor is created.',
  onSourceComplete: 'Run code when the document is ready for diff capture.',
  onSourceSignalsComplete: 'Run code after source signals finish building.',
  onTransaction: 'Observe each editor transaction.',
  onEditorDestroy: 'Run cleanup after an editor is destroyed.',
  onContentError: 'Handle document import and content errors.',
  onReady: 'Enable document actions after the Editor is ready.',
  onCommentsUpdate: 'React when comments change.',
  onTrackedChangeBubbleAccept: 'React when a person accepts a tracked change from its sidebar bubble.',
  onTrackedChangeBubbleReject: 'React when a person rejects a tracked change from its sidebar bubble.',
  onContentControlActiveChange: 'React when the active content control changes.',
  onContentControlClick: 'React when a person selects a content control.',
  onAwarenessUpdate: 'React when collaboration awareness changes.',
  onLocked: 'React when the Editor locks or unlocks.',
  onPdfDocumentReady: 'Run code when a PDF document is ready.',
  onSidebarToggle: 'React when the sidebar opens or closes.',
  onCollaborationReady: 'Enable shared-document actions when collaboration is ready.',
  onCollaborationConnectionChange: 'React when the collaboration connection is lost, retries, recovers, or fails.',
  onCollaborationSessionChange: 'Observe current collaboration permission and synchronization before enabling editing.',
  onEditorUpdate: 'React after document content changes.',
  onTrackedChangesBulkDecision: 'React after Accept All or Reject All finishes, including permission-denied counts.',
  onTrackedChangesRestored: 'React when Undo or Redo brings back tracked changes, with their IDs.',
  onException: 'Handle SuperDoc runtime exceptions.',
  onCommentsListChange: 'React when the comments list is rendered.',
  onPaginationUpdate: 'Read the page count after a layout update.',
  onListDefinitionsChange: 'React when list definitions change.',
  onZoomChange: 'React when the zoom level changes.',
  onViewportChange: 'React when fit-to-width measurements change.',
  onPageMarginsChange: 'React after a ruler drag changes a section margin.',
  format: 'Declare the input document format.',
  editorExtensions: 'Legacy v1 extension field. SuperDoc v2 ignores it.',
  extensions: 'Add extensions created with `defineSuperDocExtension`.',
  isInternal: 'Set whether the current user creates and reviews internal comments.',
  title: 'Set the fallback filename used when exporting.',
  conversations: 'Load conversation data.',
  comments: 'Legacy comment visibility setting.',
  hyperlinks: 'Choose what happens when a person activates a hyperlink.',
  trackChanges: 'Configure replacement review and tracked-change colors.',
  changes: 'Limit how many attributed change records each session keeps.',
  isLocked: 'Set the initial shared lock metadata.',
  handleImageUpload: 'Store images inserted into the document.',
  lockedBy: 'Identify the user who locked the Editor.',
  rulers: 'Show the measurement ruler.',
  rulerContainer: 'Choose where the ruler renders.',
  suppressDefaultDocxStyles: 'Skip SuperDoc default DOCX styles.',
  jsonOverride: 'Replace imported content with JSON.',
  disableContextMenu: 'Disable the built-in slash and context menu.',
  html: 'Initialize the Editor with HTML.',
  markdown: 'Initialize the Editor with Markdown.',
  onUnsupportedContent: 'Handle HTML elements dropped during import.',
  warnOnUnsupportedContent: 'Warn when HTML import drops unsupported elements.',
  isDebug: 'Enable debug behavior.',
  viewOptions: 'Set DOCX-compatible document view options.',
  contained: 'Keep the Editor inside a fixed-height scrolling container.',
  cspNonce: 'Apply a Content Security Policy nonce to SuperDoc runtime styles.',
  licenseKey: 'Set the client-visible license identity sent with document-open telemetry.',
  telemetry: 'Configure telemetry sent when a DOCX becomes ready.',
  proofing: 'Configure spelling and grammar checks.',
  fonts: 'Configure document fonts and font asset loading.',
  collaborationRecoveryKey: 'Enable browser recovery copies with an opaque key scoped to the current account and room.',
  workerUrls: 'Set the provider-extension collaboration worker URL.',
  workerStartupTimeoutMs: 'Set how long the provider-extension collaboration worker may take to start.',
  useLayoutEngine: 'Pass or omit layout engine options when a DOCX editor opens.',
  zoom: 'Set the initial zoom and fit-to-width behavior.',
  measurementUnit: 'Set the ruler and measurement unit.',
  onFontsResolved: 'Receive the early font-resolution report.',
  onPageCountKnown: 'Read the page count before paint.',
  onFontsChanged: 'Receive final font loading and substitution results.',
} satisfies Record<ConfigFieldName, string>;

const lifecycleGuide = { label: 'Lifecycle and events', href: '/editor/lifecycle-and-events' } as const;

const presentation = {
  selector: {
    kind: 'starter',
    example: { value: "'#editor'", code: "selector: '#editor'" },
  },
  document: {
    kind: 'starter',
    example: { value: "'/sample.docx'", code: "document: '/sample.docx'" },
    guide: { label: 'Load and save documents', href: '/editor/load-and-save-documents' },
  },
  documentMode: {
    kind: 'starter',
    default: "'editing'",
    example: { value: "'suggesting'", code: "documentMode: 'suggesting'" },
    guide: { label: 'Document modes', href: '/editor/document-modes' },
  },
  viewing: {
    default: "{ comments: false, trackedChanges: 'original' }",
    example: {
      value: "{ comments: true, trackedChanges: 'markup' }",
      code: "viewing: {\n  comments: true,\n  trackedChanges: 'markup',\n}",
    },
    guide: { label: 'Document modes', href: '/editor/document-modes' },
  },
  keyboardShortcuts: {
    guide: { label: 'Built-in keyboard shortcuts', href: '/editor/configuration#built-in-keyboard-shortcuts' },
  },
  allowSelectionInViewMode: {
    default: 'false',
    guide: { label: 'Document modes', href: '/editor/document-modes' },
  },
  user: {
    kind: 'starter',
    default: "{ id: null, name: 'Default SuperDoc user', email: null }",
    example: {
      value: "{ id: 'jordan', name: 'Jordan Lee', … }",
      code: "user: {\n  id: 'jordan',\n  name: 'Jordan Lee',\n  email: 'jordan@example.com',\n}",
    },
  },
  ui: {
    example: {
      value: '{ toolbar: … }',
      code: "ui: { toolbar: { container: '#toolbar' } }",
    },
    guide: { label: 'Choose your interface', href: '/editor/who-renders-the-ui' },
  },
  locale: {
    default: "'en'",
    example: { value: "'pt-BR'", code: "locale: 'pt-BR'" },
  },
  translations: {
    example: {
      value: "{ 'pt-BR': … }",
      code: "translations: {\n  'pt-BR': { 'toolbar.search': 'Buscar no contrato' },\n}",
    },
  },
  interaction: {
    description:
      'Client-side interaction policy, independent of ui and not an authorization boundary. ' +
      'Set contentControls.atomicLockedBlocks to true to treat contentLocked and sdtContentLocked block controls ' +
      'as units during caret navigation and selection. The default is false.',
    type: `{
  contentControls?: { atomicLockedBlocks?: boolean; };
  comments?: { level?: CommentInteractionLevel; };
  trackedChanges?: { allowDecisions?: boolean; };
}`,
    example: { value: '{ comments: … }', code: "interaction: { comments: { level: 'read' } }" },
    guide: { label: 'Interaction and permissions', href: '/editor/interaction-permissions' },
  },
  permissionResolver: {
    guide: { label: 'Interaction and permissions', href: '/editor/interaction-permissions' },
  },
  collaborationRecoveryKey: {
    guide: { label: 'Run a collaboration server', href: '/editor/collaboration/run-a-server' },
  },
  surfaces: {
    example: { value: '{ dialog: … }', code: 'surfaces: { dialog: { closeOnEscape: true } }' },
    guide: { label: 'Dialogs and surfaces', href: '/editor/dialogs-and-surfaces' },
  },
  hyperlinks: {
    example: { value: '{ onActivate: … }', code: 'hyperlinks: { onActivate: handleHyperlinkActivation }' },
    guide: { label: 'Hyperlinks', href: '/editor/built-in-ui/hyperlinks' },
  },
  toolbar: {
    example: { value: "'#toolbar'", code: "toolbar: '#toolbar'" },
    guide: { label: 'Configure the toolbar', href: '/editor/built-in-ui/configure-the-toolbar' },
  },
  toolbarGroups: {
    guide: { label: 'Configure the toolbar', href: '/editor/built-in-ui/configure-the-toolbar' },
  },
  toolbarIcons: {
    guide: { label: 'Configure the toolbar', href: '/editor/built-in-ui/configure-the-toolbar' },
  },
  toolbarTexts: {
    guide: { label: 'Configure the toolbar', href: '/editor/built-in-ui/configure-the-toolbar' },
  },
  uiDisplayFallbackFont: {
    example: { value: "'Inter, sans-serif'", code: "uiDisplayFallbackFont: 'Inter, sans-serif'" },
  },
  theme: {
    example: { value: 'createTheme(productTheme)', code: 'theme: createTheme(productTheme)' },
    guide: { label: 'Theme one Editor', href: '/editor/theming#theme-one-editor' },
  },
  appearance: {
    example: { value: "'system'", code: "appearance: 'system'" },
    guide: { label: 'Switch to dark mode', href: '/editor/theming#switch-to-dark-mode' },
  },
  trackChanges: {
    default: "{ enabled: true, replacementMode: 'grouped' }",
    example: {
      value: "{ replacementMode: 'separate' }",
      code: "trackChanges: { replacementMode: 'separate' }",
    },
    guide: { label: 'Track changes', href: '/editor/track-changes' },
  },
  comments: {
    status: 'Deprecated. Use viewing.comments.',
    guide: { label: 'Document modes', href: '/editor/document-modes' },
  },
  contained: {
    default: 'false',
    example: { value: 'true', code: 'contained: true' },
    guide: { label: 'Responsive layout', href: '/editor/built-in-ui/responsive-layout' },
  },
  zoom: {
    default: "{ initial: 100, mode: 'manual' }",
    example: { value: "{ mode: 'fit-width' }", code: "zoom: { mode: 'fit-width' }" },
    guide: { label: 'Responsive layout', href: '/editor/built-in-ui/responsive-layout' },
  },
  measurementUnit: {
    default: "'in'",
    example: { value: "'cm'", code: "measurementUnit: 'cm'" },
    guide: { label: 'Ruler', href: '/editor/built-in-ui/ruler' },
  },
  onPageMarginsChange: {
    example: {
      value: '({ side, value }) => { … }',
      code: 'onPageMarginsChange: ({ side, value }) => {\n  console.info(side, value);\n}',
    },
    guide: { label: 'Ruler', href: '/editor/built-in-ui/ruler' },
  },
  modules: {
    type: '{\n  trackChanges?: TrackChangesModuleConfig;\n}',
    status: 'The trackChanges module path is deprecated. Use the top-level trackChanges field.',
  },
  editorExtensions: {
    status: 'Ignored by superdoc@2. Use extensions.',
  },
  extensions: {
    example: { value: '[myExtension]', code: 'extensions: [myExtension]' },
  },
  cspNonce: {
    guide: { label: 'Secure integration', href: '/editor/secure-integration' },
  },
  licenseKey: {
    example: { value: 'licenseKey', code: 'licenseKey' },
    guide: { label: 'License', href: '/editor/license' },
  },
  telemetry: {
    type: '{\n  enabled: boolean;\n  endpoint?: string;\n  metadata?: Record<string, unknown>;\n}',
    default: '{ enabled: true }',
    example: { value: '{ enabled: false }', code: 'telemetry: { enabled: false }' },
    guide: { label: 'Telemetry', href: '/editor/telemetry' },
  },
  proofing: {
    example: { value: '{ enabled, provider }', code: 'proofing: { enabled: true, provider }' },
    guide: { label: 'Add proofing', href: '/editor/platform/proofing' },
  },
  fonts: {
    example: { value: '{ assetBaseUrl: … }', code: "fonts: { assetBaseUrl: '/fonts/' }" },
  },
  workerUrls: {
    example: {
      value: '{ collaboration: … }',
      code: "workerUrls: { collaboration: '/workers/collaboration-worker.js' }",
    },
    guide: { label: 'Use your own provider', href: '/editor/collaboration/use-your-own-provider' },
  },
  onReady: {
    kind: 'starter',
    example: {
      value: '() => { … }',
      code: "onReady: () => {\n  console.info('SuperDoc is ready.');\n}",
    },
    guide: lifecycleGuide,
  },
  onContentError: {
    kind: 'starter',
    example: {
      value: '({ error }) => { … }',
      code: 'onContentError: ({ error }) => {\n  console.error(error);\n}',
    },
    guide: lifecycleGuide,
  },
  onException: {
    kind: 'starter',
    example: { value: '({ error }) => { … }', code: 'onException: ({ error }) => {\n  console.error(error);\n}' },
    guide: lifecycleGuide,
  },
  layoutEngineOptions: {
    example: {
      value: '{ virtualization: … }',
      code: 'layoutEngineOptions: {\n  virtualization: { enabled: true, window: 5, overscan: 1 },\n}',
    },
    guide: { label: 'Performance', href: '/editor/performance-and-large-documents' },
  },
  changes: {
    example: {
      value: '{ retainRecords: 500, … }',
      code: 'changes: { retainRecords: 500, retainBytes: 4 * 1024 * 1024 }',
    },
    guide: { label: 'Record changes', href: '/editor/collaboration/record-changes' },
  },
  workerStartupTimeoutMs: {
    default: '30000',
    example: { value: '60000', code: 'workerStartupTimeoutMs: 60000' },
    guide: { label: 'Performance', href: '/editor/performance-and-large-documents' },
  },
} satisfies Partial<Record<ConfigFieldName, ConfigPresentation>>;

const generatedFieldNames = new Set(generatedEditorConfig.fields.map((field) => field.name));
const groupByField = new Map<string, string>();
const orderByField = new Map<string, number>();

for (const [group, fields] of Object.entries(fieldsByGroup)) {
  for (const field of fields) {
    if (!generatedFieldNames.has(field)) continue;
    if (groupByField.has(field)) throw new Error(`Config field ${field} appears in more than one group.`);
    groupByField.set(field, group);
    orderByField.set(field, orderByField.size);
  }
}

export const editorConfigExplorer: ConfigExplorerData = {
  ...generatedEditorConfig,
  syntax: parseSyntax(generatedEditorConfig.syntax),
  fields: generatedEditorConfig.fields
    .map((field): ConfigField => {
      const group = groupByField.get(field.name);
      if (!group) throw new Error(`Generated Config field ${field.name} needs a presentation group.`);
      const details = findPresentation<ConfigPresentation>(presentation, field.name);
      const guide = details?.guide ?? (group === 'lifecycle' ? lifecycleGuide : undefined);
      return { ...field, ...details, summary: findPresentation(summaries, field.name), group, guide };
    })
    .sort(
      (left, right) =>
        (orderByField.get(left.name) ?? Number.MAX_SAFE_INTEGER) -
        (orderByField.get(right.name) ?? Number.MAX_SAFE_INTEGER),
    ),
};

function parseSyntax(syntax: string): ConfigExplorerData['syntax'] {
  if (syntax === 'nested-property' || syntax === 'typed-variable') return syntax;
  throw new Error(`Generated Config reference has unknown syntax ${syntax}.`);
}
