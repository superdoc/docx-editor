type IdentityFields = Readonly<{
  id?: unknown;
  email?: unknown;
  name?: unknown;
}>;

type IdentityLike = IdentityFields | Readonly<Record<string, unknown>> | null | undefined;

export interface NormalizedActorIdentity {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly hasId: boolean;
  readonly hasEmail: boolean;
}

export const normalizeActorId = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  return value.trim();
};

export const normalizeActorEmail = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  return trimmed.toLowerCase();
};

export const normalizeActorName = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  return trimmed.toLowerCase();
};

export const getActorIdentity = (value: IdentityLike): NormalizedActorIdentity => {
  const record = value ?? {};
  const id = normalizeActorId(record.id);
  const email = normalizeActorEmail(record.email);
  const name = typeof record.name === 'string' ? record.name : '';
  return {
    id,
    email,
    name,
    hasId: id.length > 0,
    hasEmail: email.length > 0,
  };
};

export const actorIdentitiesMatch = ({ current, other }: { current?: IdentityLike; other?: IdentityLike }): boolean => {
  const currentIdentity = getActorIdentity(current);
  const otherIdentity = getActorIdentity(other);

  if (currentIdentity.hasId && otherIdentity.hasId) {
    return currentIdentity.id === otherIdentity.id;
  }

  if (currentIdentity.hasEmail && otherIdentity.hasEmail) {
    return currentIdentity.email === otherIdentity.email;
  }

  return false;
};

export const getActorIdentityKey = ({
  actor,
  fallbackKey = '',
}: {
  actor?: IdentityLike;
  fallbackKey?: string | number | null | undefined;
}): string => {
  const identity = getActorIdentity(actor);
  if (identity.hasId) return `id:${identity.id}`;
  if (identity.hasEmail) return `email:${identity.email}`;

  const fallback =
    typeof fallbackKey === 'number' ? String(fallbackKey) : typeof fallbackKey === 'string' ? fallbackKey.trim() : '';
  if (fallback) return `fallback:${fallback}`;
  return '';
};
