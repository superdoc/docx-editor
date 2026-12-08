import sourceResolve from './vite.sourceResolve';

const baseConfig = {
  resolve: sourceResolve,
  environments: {
    ssr: {
      resolve: sourceResolve,
    },
  },
};

export default baseConfig;
