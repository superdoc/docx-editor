export const requiredEntryPoints = [
  'superdoc/src/public/index.d.ts',
  'superdoc/src/public/index.d.cts',
  'superdoc/src/public/ui.d.ts',
  'superdoc/src/public/ui.d.cts',
  'superdoc/src/public/ui-react.d.ts',
  'superdoc/src/public/ui-react.d.cts',
  'superdoc/src/public/ui-vue.d.ts',
  'superdoc/src/public/ui-vue.d.cts',
  'superdoc/src/public/collaboration-upgrade-engine.d.ts',
  'superdoc/src/public/collaboration-upgrade-engine.d.cts',
  'superdoc/src/public/collaboration-server/bounded-transport.d.ts',
  'superdoc/src/public/collaboration.d.ts',
  'superdoc/src/public/collaboration.d.cts',
  'superdoc/src/public/collaboration-validation.d.ts',
  'superdoc/src/public/collaboration-worker.d.ts',
  'superdoc/src/public/collaboration-worker.d.cts',
];

export const baseTsconfigIncludes = ['src', '../document-api/src'];

export interface Relocation {
  pkg: string;
  distEntry: string;
  matchSubpaths: boolean;
  viteIncludes: string[];
  tsconfigIncludes: string[];
}

export const relocations: Relocation[] = [
  {
    pkg: '@superdoc/contracts',
    distEntry: 'layout-engine/contracts/src/index.d.ts',
    matchSubpaths: true,
    viteIncludes: ['../layout-engine/contracts/src/**/*'],
    tsconfigIncludes: ['../layout-engine/contracts/src'],
  },
  {
    pkg: '@superdoc/dom-contract',
    distEntry: 'layout-engine/dom-contract/src/index.d.ts',
    matchSubpaths: true,
    viteIncludes: ['../layout-engine/dom-contract/src/**/*'],
    tsconfigIncludes: ['../layout-engine/dom-contract/src'],
  },
  {
    pkg: '@superdoc/layout-bridge',
    distEntry: 'layout-engine/layout-bridge/src/index.d.ts',
    matchSubpaths: true,
    viteIncludes: ['../layout-engine/layout-bridge/src/**/*'],
    tsconfigIncludes: ['../layout-engine/layout-bridge/src'],
  },
  {
    pkg: '@superdoc/layout-engine',
    distEntry: 'layout-engine/layout-engine/src/index.d.ts',
    matchSubpaths: true,
    viteIncludes: ['../layout-engine/layout-engine/src/**/*'],
    tsconfigIncludes: ['../layout-engine/layout-engine/src'],
  },
  {
    pkg: '@superdoc/painter-dom',
    distEntry: 'layout-engine/painters/dom/src/index.d.ts',
    matchSubpaths: true,
    viteIncludes: ['../layout-engine/painters/dom/src/**/*'],
    tsconfigIncludes: ['../layout-engine/painters/dom/src'],
  },
  {
    pkg: '@superdoc/style-engine/ooxml',
    distEntry: 'layout-engine/style-engine/src/ooxml/index.d.ts',
    matchSubpaths: false,
    viteIncludes: ['../layout-engine/style-engine/src/ooxml/**/*', '../layout-engine/style-engine/src/cascade.ts'],
    tsconfigIncludes: ['../layout-engine/style-engine/src/ooxml', '../layout-engine/style-engine/src/cascade.ts'],
  },
  {
    pkg: '@superdoc/style-engine',
    distEntry: 'layout-engine/style-engine/src/index.d.ts',
    matchSubpaths: false,
    viteIncludes: ['../layout-engine/style-engine/src/**/*'],
    tsconfigIncludes: ['../layout-engine/style-engine/src'],
  },
  {
    pkg: '@superdoc/word-layout',
    distEntry: 'word-layout/src/index.d.ts',
    matchSubpaths: true,
    viteIncludes: ['../word-layout/src/**/*'],
    tsconfigIncludes: ['../word-layout/src'],
  },
  {
    pkg: '@superdoc/font-system',
    distEntry: 'shared/font-system/src/index.d.ts',
    matchSubpaths: true,
    viteIncludes: [],
    tsconfigIncludes: [],
  },
];

export const sharedCommonDtsTargets = [
  'list-marker-utils.ts',
  'layout-constants.ts',
  'comments-types.ts',
  'list-numbering/index.ts', // SD-3222: re-exported by the v1 layout-adapter's list-helpers
];

export const relocationGuardPackages = [
  '@superdoc/document-api',
  '@superdoc/contracts',
  '@superdoc/dom-contract',
  '@superdoc/layout-bridge',
  '@superdoc/layout-engine',
  '@superdoc/painter-dom',
  '@superdoc/style-engine',
  '@superdoc/word-layout',
  '@superdoc/common',
  '@superdoc/common/list-marker-utils',
  '@superdoc/common/list-numbering',
];

export const unshimmedPrivateSpecifiers = [
  '@superdoc/style-engine',
  '@superdoc/word-layout',
  '@superdoc/common/list-numbering',
];

export const rule1Allowlist: Record<string, string> = {};

export interface PublicContractEntry {
  subpath: string;
  tier: string;
  note: string;
}

export const publicContract: Record<
  'supported' | 'legacy' | 'legacyRaw' | 'asset' | 'deprecated',
  PublicContractEntry[]
> = {
  supported: [
    { subpath: '.', tier: 'supported', note: 'root facade; routes through src/public/index.ts' },
    {
      subpath: './url',
      tier: 'supported',
      note: 'root facade that loads the DOCX Engine by URL; routes through src/public/index.ts',
    },
    { subpath: './ui', tier: 'supported', note: 'v2-native UI controller; routes through src/public/ui.ts' },
    {
      subpath: './ui/react',
      tier: 'supported',
      note: 'v2-native UI React bindings; routes through src/public/ui-react.ts',
    },
    {
      subpath: './ui/vue',
      tier: 'supported',
      note: 'v2-native UI Vue bindings; routes through src/public/ui-vue.ts',
    },
    {
      subpath: './collaboration-upgrade-engine',
      tier: 'supported',
      note: 'Node-only collaboration upgrade builder and validator; routes through src/public/collaboration-upgrade-engine.ts',
    },
    {
      subpath: './collaboration',
      tier: 'supported',
      note: 'Import-safe browser and server collaboration room resolver; routes through src/public/collaboration.ts',
    },
    {
      subpath: './collaboration-server',
      tier: 'supported',
      note: 'Node ESM extension for bounded Hocuspocus transfers',
    },
    {
      subpath: './collaboration-validation',
      tier: 'supported',
      note: 'Node ESM collaboration update classification against accepted room state',
    },
    {
      subpath: './collaboration-worker',
      tier: 'supported',
      note: 'Browser worker bootstrap for customer collaboration provider adapters; routes through src/public/collaboration-worker.ts',
    },
  ],
  legacy: [],
  legacyRaw: [],
  asset: [
    { subpath: './style.css', tier: 'asset', note: 'CSS bundle; no types' },
    { subpath: './style.layered.css', tier: 'asset', note: 'Layered CSS bundle; no types' },
    { subpath: './locales/en.json', tier: 'asset', note: 'English interface strings for translation tools; no types' },
  ],
  deprecated: [],
};

export const typeSurface = {
  requiredEntryPoints,
  baseTsconfigIncludes,
  relocations,
  sharedCommonDtsTargets,
  relocationGuardPackages,
  unshimmedPrivateSpecifiers,
  rule1Allowlist,
  publicContract,
};
