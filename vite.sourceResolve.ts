import path from 'path';

const sourceResolve = {
  conditions: ['source'],
  alias: [
    { find: '@superdoc/document-api', replacement: path.resolve(__dirname, 'packages/document-api/src/index.ts') },
    {
      find: '@superdoc/layout-resolved',
      replacement: path.resolve(__dirname, 'packages/layout-engine/layout-resolved/src/index.ts'),
    },
    {
      find: '@superdoc/layout-bridge',
      replacement: path.resolve(__dirname, 'packages/layout-engine/layout-bridge/src/index.ts'),
    },
    { find: '@superdoc/common', replacement: path.resolve(__dirname, 'shared/common') },
    { find: '@shared', replacement: path.resolve(__dirname, 'shared') },
  ],
};

export default sourceResolve;
