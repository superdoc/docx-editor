import generatedLoadingConfig from '@/generated/loading-config-reference.json';
import type { ConfigExplorerData, ConfigField, ConfigFieldExample } from './config-explorer';
import { requirePresentation } from './config-presentation';
import type { UIConfig } from 'superdoc';

type LoadingField = Extract<keyof UIConfig, 'loading'>;
type LoadingPresentation = {
  default: string;
  example: ConfigFieldExample;
  group: 'overlay';
  summary: string;
};

const presentation = {
  loading: {
    default: 'true',
    example: { value: 'false', code: 'loading: false' },
    group: 'overlay',
    summary: 'Choose whether SuperDoc renders the document loading overlay.',
  },
} satisfies Record<LoadingField, LoadingPresentation>;

export const loadingConfigExplorer: ConfigExplorerData = {
  id: 'loading-config',
  name: 'UIConfig',
  root: 'ui',
  label: 'loading UI configuration',
  path: ['ui'],
  copyMode: 'selected-field',
  groups: [{ id: 'overlay', label: 'Overlay' }],
  fields: generatedLoadingConfig.fields.map(presentField),
};

function presentField(field: ConfigField): ConfigField {
  return { ...field, ...requirePresentation(presentation, field, 'Loading') };
}
