import { describe, expect, it } from 'vite-plus/test';
import { resolveLocale, type RequestedLocale } from './resolve-locale.js';

const BUNDLED = ['en', 'pt-BR'];

const CASES: readonly { readonly requested: RequestedLocale; readonly available: readonly string[] }[] = [
  { requested: undefined, available: BUNDLED },
  { requested: [], available: BUNDLED },
  { requested: 'pt-BR', available: BUNDLED },
  { requested: 'PT-br', available: BUNDLED },
  { requested: 'en-GB', available: BUNDLED },
  { requested: 'pt', available: BUNDLED },
  { requested: 'pt-PT', available: BUNDLED },
  { requested: 'pt-BR-u-ca-gregory', available: BUNDLED },
  { requested: ['fr-FR', 'pt-BR', 'en'], available: BUNDLED },
  { requested: ['en-US', 'pt-BR'], available: BUNDLED },
  { requested: ['en-Shaw', 'pt-BR'], available: BUNDLED },
  { requested: ['', 'not a tag', 'pt-BR'], available: BUNDLED },
  { requested: 'xx-invalid-tag-!!', available: BUNDLED },
  { requested: Object.freeze(['de-DE', 'pt-BR']), available: BUNDLED },
  { requested: 'zh-Hant-TW', available: ['en', 'zh-Hant', 'zh-Hans'] },
  { requested: 'zh-TW', available: ['en', 'zh-Hans', 'zh-Hant'] },
  { requested: 'zh-Hant-TW', available: ['en', 'zh-Hans'] },
  { requested: 'sr-Cyrl', available: ['en', 'sr-Latn'] },
];

describe('resolveLocale', () => {
  it('records the pack and format locale chosen for each request', async () => {
    const lines = CASES.map(({ requested, available }) => {
      const { packLocale, formatLocale } = resolveLocale(requested, available);
      const request = requested === undefined ? 'undefined' : JSON.stringify(requested);
      return `${request} from ${JSON.stringify(available)} -> pack ${packLocale}, format ${formatLocale}`;
    });
    await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot('./__snapshots__/resolve-locale.txt');
  });
});
