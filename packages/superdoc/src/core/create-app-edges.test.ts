import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { ENGLISH_I18N } from './i18n/create-i18n.js';

const createVueAppMock = vi.hoisted(() => vi.fn());
const createPiniaMock = vi.hoisted(() => vi.fn());
const useSuperdocStoreMock = vi.hoisted(() => vi.fn());
const useCommentsStoreMock = vi.hoisted(() => vi.fn());
const clickOutsideDirectiveMock = vi.hoisted(() => vi.fn());

vi.mock('./vue-feature-flags.js', () => ({ createVueApp: createVueAppMock }));
vi.mock('pinia', () => ({ createPinia: createPiniaMock }));
vi.mock('@superdoc/common', () => ({ vClickOutside: clickOutsideDirectiveMock }));
vi.mock('../stores/superdoc-store', () => ({ useSuperdocStore: useSuperdocStoreMock }));
vi.mock('../stores/comments-store', () => ({ useCommentsStore: useCommentsStoreMock }));
vi.mock('../composables/use-high-contrast-mode', () => ({
  HIGH_CONTRAST_MODE_KEY: Symbol('high-contrast-mode'),
}));
vi.mock('../SuperDoc.vue', () => ({ default: { name: 'SuperDocMock' } }));

const setupAppMocks = () => {
  const app = { use: vi.fn(), directive: vi.fn(), provide: vi.fn(), unmount: vi.fn() };
  createVueAppMock.mockReturnValue(app);
  createPiniaMock.mockReturnValue({});
  useSuperdocStoreMock.mockReturnValue({});
  useCommentsStoreMock.mockReturnValue({});
  return { app };
};

const highContrastMode = { isHighContrastMode: { value: false }, setHighContrastMode: () => {} };

describe('createSuperdocVueApp', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it('returns the Vue app with all stores', async () => {
    const { app } = setupAppMocks();
    const { createSuperdocVueApp } = await import('./create-app.js');
    const result = createSuperdocVueApp({ highContrastMode, i18n: ENGLISH_I18N });
    expect(result.app).toBe(app);
    expect(result.pinia).toBeDefined();
    expect(result.superdocStore).toBeDefined();
    expect(result.commentsStore).toBeDefined();
  });
});
