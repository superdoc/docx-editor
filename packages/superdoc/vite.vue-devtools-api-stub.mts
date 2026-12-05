import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const vueDevtoolsApiStubAlias = {
  find: /^@vue\/devtools-api$/,
  replacement: path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'src/core/vue-devtools-api-stub.ts'),
};
