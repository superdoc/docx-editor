import generatedEditorConfig from '@/generated/ruler-editor-config-reference.json';
import generatedUiConfig from '@/generated/ruler-ui-config-reference.json';
import type { ConfigExplorerData, ConfigField, ConfigFieldExample } from './config-explorer';
import { requirePresentation } from './config-presentation';
import type { Config, UIConfig } from 'superdoc';

type RulerField = Extract<keyof UIConfig, 'ruler'> | Extract<keyof Config, 'measurementUnit' | 'onPageMarginsChange'>;
type RulerGroupId = 'ruler' | 'measurements' | 'events';
type RulerPresentation = {
  default?: string;
  example: ConfigFieldExample;
  group: RulerGroupId;
  summary: string;
};

const presentation = {
  ruler: {
    default: 'false',
    example: { value: 'true', code: 'ruler: true' },
    group: 'ruler',
    summary: 'Show the horizontal ruler, or provide a container for an external mount.',
  },
  measurementUnit: {
    default: "'in'",
    example: { value: "'cm'", code: "measurementUnit: 'cm'" },
    group: 'measurements',
    summary: 'Display measurements across this Editor in inches or centimeters.',
  },
  onPageMarginsChange: {
    example: {
      value: '({ side, value }) => console.log(side, value)',
      code: 'onPageMarginsChange: ({ side, value }) => console.log(side, value)',
    },
    group: 'events',
    summary: 'Run application code after a ruler drag changes a section margin.',
  },
} satisfies Record<RulerField, RulerPresentation>;

const fieldOrder = ['ruler', 'measurementUnit', 'onPageMarginsChange'] satisfies readonly RulerField[];

export const rulerConfigExplorer: ConfigExplorerData = {
  id: 'ruler-config',
  name: 'Ruler',
  sources: ['UIConfig', 'Config'],
  root: 'config',
  label: 'ruler configuration',
  path: [],
  copyMode: 'selected-field',
  groups: [
    { id: 'ruler', label: 'Ruler', path: ['ui'] },
    { id: 'measurements', label: 'Measurements' },
    { id: 'events', label: 'Events' },
  ],
  fields: [...generatedUiConfig.fields, ...generatedEditorConfig.fields]
    .sort((left, right) => fieldPosition(left) - fieldPosition(right))
    .map(presentField),
};

function fieldPosition(field: ConfigField) {
  return fieldOrder.findIndex((name) => name === field.name);
}

function presentField(field: ConfigField): ConfigField {
  const fieldPresentation: RulerPresentation = requirePresentation(presentation, field, 'Ruler');
  return {
    ...field,
    name: field.name === 'ruler' ? 'ui.ruler' : field.name,
    key: field.name,
    default: fieldPresentation.default,
    example: fieldPresentation.example,
    group: fieldPresentation.group,
    summary: fieldPresentation.summary,
  };
}
