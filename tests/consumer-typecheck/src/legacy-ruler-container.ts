import type { Config } from 'superdoc';

const _selectorForm: Config = {
  selector: '#editor',
  rulers: true,
  rulerContainer: '#ruler',
};

declare const rulerHost: HTMLElement;
const _elementForm: Config = {
  selector: '#editor',
  rulerContainer: rulerHost,
};

const _mixedForm: Config = {
  selector: '#editor',
  rulerContainer: '#legacy-ruler',
  ui: { ruler: { container: '#canonical-ruler' } },
};

void [_selectorForm, _elementForm, _mixedForm];
