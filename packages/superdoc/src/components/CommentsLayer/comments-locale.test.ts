import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { createPinia, setActivePinia } from 'pinia';
import type { VueWrapper } from '@vue/test-utils';
import { useSuperdocStore } from '../../stores/superdoc-store.js';
import { ENGLISH_I18N, loadSuperDocI18n, type SuperDocI18n } from '../../core/i18n/create-i18n.js';
import { recordSurfaceText } from '../../test-support/surface-text.js';
import {
  COMMENT_USER as USER,
  COMMENTS_SURFACES as SURFACES,
  mountComposer,
  mountOpenThread,
  mountResolvedThread,
  type CommentsMounter as Mounter,
} from '../../test-support/comments-surfaces.js';
import { loadBundledLocales } from '../../test-support/bundled-locales.js';

const portuguese = await loadSuperDocI18n({ locale: 'pt-BR' });
const portugueseWithTranslation = await loadSuperDocI18n({
  locale: 'pt-BR',
  translations: { 'pt-BR': { 'comments.replyPrompt': 'Escreva uma resposta' } },
});

const wrappers: VueWrapper[] = [];
afterEach(() => {
  for (const wrapper of wrappers.splice(0)) wrapper.unmount();
  document.body.innerHTML = '';
});

const LOCALES: readonly { readonly name: string; readonly i18n: SuperDocI18n }[] = await loadBundledLocales();

const CASES = [
  ...SURFACES.flatMap((surface) =>
    LOCALES.map((locale) => ({ surface, locale, title: `${surface.name}.${locale.name}` })),
  ),
  {
    surface: { name: 'open-thread', mount: mountOpenThread },
    locale: { name: 'pt-BR-with-translations', i18n: portugueseWithTranslation },
    title: 'open-thread.pt-BR-with-translations',
  },
];

function render(mounter: Mounter, i18n: SuperDocI18n): HTMLElement {
  const host = document.body.appendChild(document.createElement('div'));
  wrappers.push(...[mounter(host, i18n)].flat());
  return host;
}

describe('comments locale', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    useSuperdocStore().user = USER;
  });

  it.each(CASES)('records $title', async ({ surface, locale, title }) => {
    const host = render(surface.mount, locale.i18n);
    await expect(recordSurfaceText(host)).toMatchFileSnapshot(`./__snapshots__/comments-locale/${title}.txt`);
  });

  it.each(SURFACES)('adds no lang to $name without a locale', ({ mount: mounter }) => {
    expect(render(mounter, ENGLISH_I18N).querySelectorAll('[lang]')).toHaveLength(0);
  });

  it('marks the comment body and the resolver name as document text', () => {
    const host = render(mountResolvedThread, portuguese);
    const actor = host.querySelector('[data-resolution-actor]');
    const body = host.querySelector('.comment');
    expect(body?.textContent).toBe('Revisar a cláusula 4');
    expect(actor?.closest('[lang]')?.getAttribute('lang')).toBe('');
    expect(body?.closest('[lang]')?.getAttribute('lang')).toBe('');
  });

  it('leaves what the user types in the composer untagged', () => {
    const textarea = render(mountComposer, portuguese).querySelector('textarea');
    expect(textarea).not.toBeNull();
    expect(textarea?.closest('[lang]')).toBeNull();
  });
});
