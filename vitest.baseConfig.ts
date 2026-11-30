import { ViteUserConfig } from 'vite-plus/test/config.js';
import sourceResolve from './vite.sourceResolve';

const baseConfig: ViteUserConfig = {
  resolve: sourceResolve,
  environments: {
    ssr: {
      resolve: sourceResolve,
    },
  },
};

export default baseConfig;
