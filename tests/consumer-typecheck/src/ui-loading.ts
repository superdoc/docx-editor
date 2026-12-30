import type { Config, SuperDoc } from 'superdoc';

const _loadingOff: Config = {
  selector: '#editor',
  ui: {
    loading: false,
  },
};

const _loadingOn: Config = {
  selector: '#editor',
  ui: {
    loading: true,
  },
};

const _allBuiltInUiOff: Config = {
  selector: '#editor',
  ui: false,
};

const _loadingOffWithToolbar: Config = {
  selector: '#editor',
  ui: {
    loading: false,
    toolbar: { container: '#toolbar' },
  },
};

declare const superdoc: SuperDoc;
const _resolvedLoading: boolean = superdoc.uiConfig.loading.enabled;

export { _loadingOff, _loadingOn, _allBuiltInUiOff, _loadingOffWithToolbar, _resolvedLoading };
