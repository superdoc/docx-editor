import { describe, expect, it, vi } from 'vite-plus/test';

import { DEFAULT_SUPERDOC_USER, normalizeSuperDocUser } from './normalize-user.js';

describe('normalizeSuperDocUser', () => {
  it('supplies a fresh non-empty author when public config omits user', () => {
    const first = normalizeSuperDocUser(undefined);
    const second = normalizeSuperDocUser(undefined);

    expect(first).toEqual(DEFAULT_SUPERDOC_USER);
    expect(first.name).toBe('Default SuperDoc user');
    expect(first).not.toBe(second);
  });

  it.each([null, undefined, '', '   ', '\t\n'])('uses the default name when the configured name is %j', (name) => {
    const onBlankName = vi.fn();
    expect(normalizeSuperDocUser({ id: 'user-1', name, email: 'ada@example.com' }, onBlankName)).toEqual({
      id: 'user-1',
      name: 'Default SuperDoc user',
      email: 'ada@example.com',
    });
    expect(onBlankName).toHaveBeenCalledTimes(1);
  });

  it('uses the default name when a supplied user has no name key', () => {
    const onBlankName = vi.fn();
    expect(normalizeSuperDocUser({ nmae: 'Ada' }, onBlankName)).toMatchObject({ name: 'Default SuperDoc user' });
    expect(onBlankName).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, null])('treats an omitted user (%j) as anonymous without reporting a blank name', (user) => {
    const onBlankName = vi.fn();
    expect(normalizeSuperDocUser(user, onBlankName)).toEqual(DEFAULT_SUPERDOC_USER);
    expect(onBlankName).not.toHaveBeenCalled();
  });

  it('trims a configured name without reporting it as blank', () => {
    const onBlankName = vi.fn();
    expect(normalizeSuperDocUser({ id: 'user-1', name: '  Ada Lovelace \n' }, onBlankName).name).toBe('Ada Lovelace');
    expect(onBlankName).not.toHaveBeenCalled();
  });

  it('preserves configured identity fields while filling omitted defaults', () => {
    expect(
      normalizeSuperDocUser({
        id: 'user-1',
        name: 'Ada Lovelace',
        email: 'ada@example.com',
        image: 'avatar.png',
      }),
    ).toEqual({
      id: 'user-1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      image: 'avatar.png',
    });
  });
});

it('validates and owns a configured comment identity', () => {
  const commentIdentity = { providerId: 'AD', userId: 'S::ada@example.test::opaque' };
  const normalized = normalizeSuperDocUser({ name: 'Ada', commentIdentity });
  commentIdentity.userId = 'mutated';
  expect(normalized.commentIdentity?.userId).toBe('S::ada@example.test::opaque');
  expect(() => normalizeSuperDocUser({ commentIdentity: { providerId: 'AD', userId: '\u0000' } })).toThrow(TypeError);
});
