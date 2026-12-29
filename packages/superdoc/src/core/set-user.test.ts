import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { createFakeV2Runtime } from './editor-runtime/conformance/fake-v2-runtime.js';
import type { EditorRuntime, EditorRuntimeUser } from './editor-runtime/index.js';
import type { Config, RuntimeDocument, User } from './types/index.js';
import { BLANK_USER_NAME_WARNING } from './helpers/normalize-user.js';

vi.mock('./v2-integration/v2-integration.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./v2-integration/v2-integration.js')>()),
  loadDefaultV2IntegrationOrFallback: () => new Promise(() => {}),
}));

const { SuperDoc } = await import('./SuperDoc.js');
type SuperDocInstance = InstanceType<typeof SuperDoc>;

interface Harness {
  registerEditorRuntime(runtime: EditorRuntime): void;
  superdocStore?: { documents: RuntimeDocument[]; user: User };
}

const instances: SuperDocInstance[] = [];

const blankNameWarnings = (warn: { mock: { calls: unknown[][] } }) =>
  warn.mock.calls.filter(([message]) => message === BLANK_USER_NAME_WARNING).length;

function mountReady(config: Partial<Config> = {}) {
  const selector = document.createElement('div');
  document.body.append(selector);
  const instance = new SuperDoc({ selector, telemetry: { enabled: false }, ...config });
  instances.push(instance);
  const harness = instance as unknown as Harness;
  const storeUser = { ...(instance.config.user as User) };
  harness.superdocStore = { documents: [], user: storeUser };
  const runtime = createFakeV2Runtime({ id: 'doc-runtime', documentId: 'doc', initialDocumentMode: 'editing' });
  const setUser = vi.fn<(user: EditorRuntimeUser) => Promise<void>>(async () => {});
  runtime.setUser = setUser;
  harness.registerEditorRuntime(runtime);
  return { instance, harness, setUser, storeUser };
}

afterEach(() => {
  for (const instance of instances.splice(0)) instance.destroy();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('SuperDoc.setUser', () => {
  it('rejects an invalid configured account synchronously before initialization', () => {
    const selector = document.createElement('div');
    document.body.append(selector);
    expect(
      () => new SuperDoc({ selector, user: { name: 'Ada', commentIdentity: { providerId: 'AD', userId: '' } } }),
    ).toThrow(TypeError);
  });

  it('returns a rejected promise for an invalid switched account without changing the user', async () => {
    const { instance, setUser } = mountReady({ user: { name: 'Ada' } });
    await expect(instance.setUser({ name: 'Bea', commentIdentity: { providerId: 'AD', userId: '' } })).rejects.toThrow(
      TypeError,
    );
    expect(instance.config.user?.name).toBe('Ada');
    expect(setUser).not.toHaveBeenCalled();
  });

  it('propagates explicit comment opt-out and return to an absent identity', async () => {
    const { instance, setUser } = mountReady({ user: { name: 'Ada' } });
    await instance.setUser({ name: 'Ada', commentIdentity: null });
    expect(setUser).toHaveBeenLastCalledWith({ name: 'Ada', commentIdentity: null });
    await instance.setUser({ name: 'Ada' });
    expect(setUser).toHaveBeenLastCalledWith({ name: 'Ada' });
    expect(setUser).toHaveBeenCalledTimes(2);
  });

  it('switches every open document and replaces the stored user in place, clearing omitted fields', async () => {
    const { instance, setUser, storeUser } = mountReady({
      user: { name: 'Jordan Lee', email: 'jordan@example.com', image: 'jordan.png' },
    });
    const configUser = instance.config.user;

    await instance.setUser({ name: 'Sam Ortiz', id: 'sam' });

    expect(setUser).toHaveBeenCalledWith({ name: 'Sam Ortiz', id: 'sam' });
    expect(instance.config.user).toBe(configUser);
    expect(instance.user).toBe(configUser);
    expect(instance.config.user).toMatchObject({ name: 'Sam Ortiz', id: 'sam' });
    expect(instance.config.user?.email ?? null).toBeNull();
    expect(instance.config.user?.image).toBeUndefined();
    expect(instance.config.user?.color).toEqual(expect.any(String));
    expect(storeUser).toMatchObject({ name: 'Sam Ortiz', id: 'sam' });
    expect(storeUser.image).toBeUndefined();
  });

  it('trims the name like construction does', async () => {
    const { instance, setUser } = mountReady({ user: { name: '  Jordan Lee  ' } });
    expect(instance.config.user?.name).toBe('Jordan Lee');
    await instance.setUser({ name: '  Sam Ortiz\n' });
    expect(setUser).toHaveBeenCalledWith({ name: 'Sam Ortiz' });
    expect(instance.config.user?.name).toBe('Sam Ortiz');
  });

  it.each([null, undefined, '', '   '])(
    'switches to the next person with the default name when the name is %j',
    async (name) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { instance, setUser } = mountReady({ user: { id: 'alice', name: 'Alice', email: 'alice@example.com' } });
      await instance.setUser({ id: 'bob', name });
      expect(setUser).toHaveBeenCalledWith({ id: 'bob', name: 'Default SuperDoc user' });
      expect(instance.config.user).toMatchObject({ id: 'bob', name: 'Default SuperDoc user' });
      expect(instance.config.user?.email ?? null).toBeNull();
      expect(blankNameWarnings(warn)).toBe(1);
    },
  );

  it('rejects a call without a user', async () => {
    const { instance, setUser } = mountReady({ user: { name: 'Jordan Lee' } });
    await expect(Reflect.apply(instance.setUser, instance, [])).rejects.toThrow(TypeError);
    expect(setUser).not.toHaveBeenCalled();
    expect(instance.config.user?.name).toBe('Jordan Lee');
  });

  it('does nothing when the user is unchanged', async () => {
    const { instance, setUser } = mountReady({ user: { name: 'Jordan Lee', email: 'jordan@example.com' } });
    await instance.setUser({ name: 'Jordan Lee', email: 'jordan@example.com' });
    expect(setUser).not.toHaveBeenCalled();
  });

  it('keeps the previous user everywhere when one document fails to switch', async () => {
    const { instance, setUser } = mountReady({ user: { name: 'Jordan Lee' } });
    const other = createFakeV2Runtime({ id: 'other-runtime', documentId: 'other', initialDocumentMode: 'editing' });
    other.setUser = vi.fn(async () => {
      throw new Error('worker closed');
    });
    (instance as unknown as Harness).registerEditorRuntime(other);

    await expect(instance.setUser({ name: 'Sam Ortiz' })).rejects.toThrow('worker closed');
    expect(instance.config.user?.name).toBe('Jordan Lee');
    expect(setUser.mock.calls.map(([user]) => user.name)).toEqual(['Sam Ortiz', 'Jordan Lee']);
  });

  it('applies overlapping switches in order, so the latest user wins', async () => {
    const { instance, setUser } = mountReady({ user: { name: 'Jordan Lee' } });
    let release!: () => void;
    setUser.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const toSam = instance.setUser({ name: 'Sam Ortiz' });
    const backToJordan = instance.setUser({ name: 'Jordan Lee' });
    await Promise.resolve();
    release();
    await Promise.all([toSam, backToJordan]);
    expect(instance.config.user?.name).toBe('Jordan Lee');
    expect(setUser.mock.calls.map(([user]) => user.name)).toEqual(['Sam Ortiz', 'Jordan Lee']);
  });

  it('leaves a destroyed instance untouched when a pending switch finishes after destroy', async () => {
    const { instance, setUser, storeUser } = mountReady({ user: { name: 'Jordan Lee' } });
    const color = instance.config.user?.color;
    const userBefore = instance.user;
    let release: () => void = () => {};
    setUser.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const switched = instance.setUser({ name: 'Sam Ortiz' });
    const queued = instance.setUser({ name: 'Riley Chen' });
    await Promise.resolve();
    instance.destroy();
    release();
    await expect(switched).resolves.toBeUndefined();
    await expect(queued).resolves.toBeUndefined();
    expect(setUser.mock.calls.map(([user]) => user.name)).toEqual(['Sam Ortiz']);
    expect(instance.config.user?.name).toBe('Jordan Lee');
    expect(instance.config.user?.color).toBe(color);
    expect(instance.user).toBe(userBefore);
    expect(storeUser.name).toBe('Jordan Lee');
  });

  it('does not revert runtimes of a destroyed instance when a pending switch fails after destroy', async () => {
    const { instance, harness, setUser } = mountReady({ user: { name: 'Jordan Lee' } });
    const other = createFakeV2Runtime({ id: 'other-runtime', documentId: 'other', initialDocumentMode: 'editing' });
    let fail: (error: Error) => void = () => {};
    other.setUser = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          fail = reject;
        }),
    );
    harness.registerEditorRuntime(other);
    const switched = instance.setUser({ name: 'Sam Ortiz' });
    await Promise.resolve();
    instance.destroy();
    fail(new Error('worker closed'));
    await expect(switched).rejects.toThrow('worker closed');
    expect(setUser.mock.calls.map(([user]) => user.name)).toEqual(['Sam Ortiz']);
    expect(instance.config.user?.name).toBe('Jordan Lee');
  });
});

it('applies a pair-only change and owns the queued provider input', async () => {
  const { instance, setUser } = mountReady({
    user: { name: 'Ada', commentIdentity: { providerId: 'AD', userId: 'old' } },
  });
  const pair = { providerId: 'AD', userId: 'S::ada@example.test::new' };
  const switched = instance.setUser({ name: 'Ada', commentIdentity: pair });
  pair.userId = 'mutated';
  await switched;
  expect(setUser).toHaveBeenCalledWith({
    name: 'Ada',
    commentIdentity: { providerId: 'AD', userId: 'S::ada@example.test::new' },
  });
  await instance.setUser({ name: 'Ada', commentIdentity: null });
  expect(setUser).toHaveBeenLastCalledWith({ name: 'Ada', commentIdentity: null });
});

describe('a blank user name', () => {
  it('warns once per instance across construction and setUser', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { instance } = mountReady({ user: { id: 'alice', name: '' } });
    expect(instance.config.user).toMatchObject({ id: 'alice', name: 'Default SuperDoc user' });
    await instance.setUser({ id: 'bob', name: '   ' });
    expect(blankNameWarnings(warn)).toBe(1);

    mountReady({ user: { name: null } });
    expect(blankNameWarnings(warn)).toBe(2);
  });

  it('stays silent when user is omitted', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { instance } = mountReady();
    expect(instance.config.user?.name).toBe('Default SuperDoc user');
    expect(blankNameWarnings(warn)).toBe(0);
  });
});
