import { writeFileSync } from 'node:fs';
import {
  V1_CONFIG_OPTIONS_MODULE,
  deriveV1ConfigOptions,
  formatTypeScript,
  renderV1ConfigOptionsModule,
} from './v1-config-options.ts';

const options = deriveV1ConfigOptions();
writeFileSync(
  V1_CONFIG_OPTIONS_MODULE,
  formatTypeScript(renderV1ConfigOptionsModule(options), V1_CONFIG_OPTIONS_MODULE),
  'utf8',
);
console.log(`Wrote ${options.length} v1 configuration options to ${V1_CONFIG_OPTIONS_MODULE}`);
