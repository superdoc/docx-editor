import type { Config } from 'superdoc';

const _orderingConfig: Config = {
  selector: '#editor',
  ui: { toolbar: { container: '#toolbar', groups: ['left', 'center', 'right'] } },
};

const _compositionConfig: Config = {
  selector: '#editor',
  ui: { toolbar: { container: '#toolbar', groups: { right: ['bold', 'italic'] } } },
};

void [_orderingConfig, _compositionConfig];
