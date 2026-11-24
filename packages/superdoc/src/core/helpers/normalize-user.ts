import { normalizeCommentIdentity } from '@superdoc/document-api';
import type { User } from '../types/index.js';

/** Public compatibility identity used when a consumer omits `config.user`. */
export const DEFAULT_SUPERDOC_USER = Object.freeze({
  id: null,
  name: 'Default SuperDoc user',
  email: null,
});

export const BLANK_USER_NAME_WARNING =
  '[SuperDoc] user.name is missing or blank; using "Default SuperDoc user". Pass a name, or omit user for anonymous mode.';

/**
 * Shared by `config.user` and `setUser`. Trims the name; a supplied user with a blank name gets the default
 * name, keeps its other fields, and calls `onBlankName`. An omitted user is anonymous and does not call it.
 */
export function normalizeSuperDocUser(user: User | null | undefined, onBlankName?: () => void): User {
  if (!user || typeof user !== 'object') return { ...DEFAULT_SUPERDOC_USER };
  const name = typeof user.name === 'string' ? user.name.trim() : '';
  const normalized: User = {
    ...DEFAULT_SUPERDOC_USER,
    ...user,
    name: name || DEFAULT_SUPERDOC_USER.name,
    ...(user.commentIdentity !== undefined ? { commentIdentity: normalizeCommentIdentity(user.commentIdentity) } : {}),
  };
  if (!name) onBlankName?.();
  return normalized;
}
