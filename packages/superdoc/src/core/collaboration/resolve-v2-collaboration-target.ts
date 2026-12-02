import { DOCX } from '@superdoc/common';
import type { DocumentCollaborationConfig, HocuspocusRetryOptions } from '../types/index.js';
import { isFiniteNumber } from '../../helpers/is-finite-number.js';

export type SupportedV2ProviderFamily = 'y-websocket' | 'hocuspocus' | 'liveblocks' | 'extension';

type V2CollaborationUnsupportedReason =
  | 'missing-target'
  | 'invalid-document-id'
  | 'invalid-server-url'
  | 'invalid-room-mode'
  | 'invalid-auth-endpoint'
  | 'invalid-base-url'
  | 'invalid-adapter-id'
  | 'invalid-provider-options'
  | 'invalid-bounded-transfer-requirement'
  | 'invalid-sync-timeout'
  | 'invalid-expected-revision-scope'
  | 'missing-auth'
  | 'mixed-auth'
  | 'unsupported-document-type'
  | 'unsupported-multi-document'
  | 'unsupported-legacy-provider'
  | 'unsupported-provider-family';

export interface NormalizedV2CollaborationTarget {
  providerFamily: SupportedV2ProviderFamily;
  documentId: string;
  serverUrl?: string;
  params?: Record<string, string>;
  token?: string | (() => string | Promise<string>);
  retry?: HocuspocusRetryOptions;
  publicApiKey?: string;
  authEndpoint?: string;
  baseUrl?: string;
  adapterId?: string;
  providerOptions?: unknown;
  requireBoundedTransfer?: boolean;
  syncTimeoutMs?: number;
  roomMode: 'join' | 'create' | 'create-or-join';
  expectedRevisionScope?: 'session' | 'room';
}

type V2CollaborationTargetResolution =
  | { ok: true; target: NormalizedV2CollaborationTarget }
  | {
      ok: false;
      reason: V2CollaborationUnsupportedReason;
      message: string;
    };

export interface LegacyCollaborationLike {
  ydoc?: unknown;
  provider?: unknown;
  providerType?: unknown;
  url?: unknown;
  [key: string]: unknown;
}

interface ResolveV2CollaborationTargetInput {
  collaboration?: unknown;
  v2Collaboration?: unknown;
  legacyCollaboration?: LegacyCollaborationLike | null;
  documentType?: string | null;
  documentCount?: number;
  authEndpointBaseUrl?: string;
}

export function readCollaborationConfig(input: { collaboration?: unknown; v2Collaboration?: unknown }): unknown {
  return input.collaboration !== undefined ? input.collaboration : input.v2Collaboration;
}

export function redactCollaborationUrl(url: unknown): string {
  if (typeof url !== 'string' || url.length === 0) return '<none>';
  try {
    const parsed = new URL(url);
    parsed.search = '';
    parsed.hash = '';
    parsed.username = '';
    parsed.password = '';
    const redactedQuery = url.includes('?') ? '?<redacted>' : '';
    return `${parsed.toString().replace(/\?$/, '')}${redactedQuery}`;
  } catch {
    const withoutCredentials = url.replace(/\/\/[^/@]+@/, '//');
    const cut = withoutCredentials.search(/[?#]/);
    if (cut === -1) return withoutCredentials;
    return `${withoutCredentials.slice(0, cut)}?<redacted>`;
  }
}

function normalizeNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function normalizeWebsocketUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'ws:' || parsed.protocol === 'wss:' ? value : null;
  } catch {
    return null;
  }
}

function normalizeHttpUrl(value: unknown, baseUrl?: string): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  if (normalized.length === 0) return null;
  try {
    const parsed = new URL(normalized);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? normalized : null;
  } catch {
    if (typeof baseUrl !== 'string' || baseUrl.trim().length === 0) return null;
    try {
      const parsed = new URL(normalized, baseUrl);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
    } catch {
      return null;
    }
  }
}

function normalizeParams(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const params: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw === 'string') params[key] = raw;
  }
  return Object.keys(params).length > 0 ? params : undefined;
}

function normalizeRoomMode(value: unknown): NormalizedV2CollaborationTarget['roomMode'] | null {
  if (value === undefined) return 'join';
  return value === 'join' || value === 'create' || value === 'create-or-join' ? value : null;
}

function normalizeSyncTimeoutMs(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  return isFiniteNumber(value) && value > 0 && value <= 2_147_483_647 ? value : null;
}

function withSyncOptions(
  resolution: V2CollaborationTargetResolution,
  syncTimeoutMs: number | undefined,
  requireBoundedTransfer: boolean,
): V2CollaborationTargetResolution {
  if (!resolution.ok) return resolution;
  return {
    ok: true,
    target: {
      ...resolution.target,
      ...(syncTimeoutMs === undefined ? {} : { syncTimeoutMs }),
      ...(requireBoundedTransfer ? { requireBoundedTransfer } : {}),
    },
  };
}

function invalidRoomMode(): V2CollaborationTargetResolution {
  return {
    ok: false,
    reason: 'invalid-room-mode',
    message: 'SuperDoc v2 collaboration roomMode must be "join", "create", or "create-or-join".',
  };
}

function readProviderType(candidate: Record<string, unknown>): string | null {
  const raw = candidate.providerType;
  return typeof raw === 'string' && raw.length > 0 ? raw.toLowerCase() : null;
}

function detectUnsupportedLegacyFamily(legacy: LegacyCollaborationLike | null | undefined): string | null {
  if (!legacy || typeof legacy !== 'object') return null;
  const providerType = typeof legacy.providerType === 'string' ? legacy.providerType.toLowerCase() : '';
  if (providerType === 'hocuspocus') return 'hocuspocus';
  if (providerType === 'liveblocks') return 'liveblocks';
  if (providerType === 'superdoc') return 'superdoc';
  if (legacy.ydoc != null || legacy.provider != null) return 'external-ydoc-provider';
  return null;
}

function resolveWebsocketFamily(
  family: 'y-websocket' | 'hocuspocus',
  candidate: Record<string, unknown>,
): V2CollaborationTargetResolution {
  const documentId = normalizeNonEmptyString(candidate.documentId);
  if (!documentId) {
    return {
      ok: false,
      reason: 'invalid-document-id',
      message: `SuperDoc v2 collaboration requires a non-empty collaboration.documentId for the "${family}" provider.`,
    };
  }
  const rawUrl = candidate.url ?? candidate.serverUrl;
  const serverUrl = normalizeWebsocketUrl(rawUrl);
  if (!serverUrl) {
    return {
      ok: false,
      reason: 'invalid-server-url',
      message:
        `SuperDoc v2 collaboration requires a valid ws:// or wss:// URL for the "${family}" provider ` +
        `(received: ${redactCollaborationUrl(rawUrl)}).`,
    };
  }
  const params = normalizeParams(candidate.params);
  const token =
    family === 'hocuspocus' && typeof candidate.token === 'function'
      ? (candidate.token as () => string | Promise<string>)
      : family === 'hocuspocus'
        ? normalizeNonEmptyString(candidate.token)
        : null;
  const roomMode = normalizeRoomMode(candidate.roomMode);
  if (!roomMode) return invalidRoomMode();
  const scope = candidate.expectedRevisionScope;
  if (scope !== undefined && !(scope === 'session' || (scope === 'room' && family === 'hocuspocus'))) {
    return {
      ok: false,
      reason: 'invalid-expected-revision-scope',
      message:
        'SuperDoc v2 collaboration.expectedRevisionScope must be "session", or "room" with the "hocuspocus" provider.',
    };
  }
  return {
    ok: true,
    target: {
      providerFamily: family,
      documentId,
      roomMode,
      serverUrl,
      ...(scope === undefined ? {} : { expectedRevisionScope: scope }),
      ...(params ? { params } : {}),
      ...(token ? { token } : {}),
      ...(family === 'hocuspocus' && candidate.retry !== undefined
        ? { retry: candidate.retry as HocuspocusRetryOptions }
        : {}),
    },
  };
}

function resolveProviderExtension(candidate: Record<string, unknown>): V2CollaborationTargetResolution {
  const adapterId = normalizeNonEmptyString(candidate.adapterId);
  if (!adapterId) {
    return {
      ok: false,
      reason: 'invalid-adapter-id',
      message: 'SuperDoc v2 provider extensions require a non-empty collaboration.adapterId.',
    };
  }
  const documentId = normalizeNonEmptyString(candidate.documentId);
  if (!documentId) {
    return {
      ok: false,
      reason: 'invalid-document-id',
      message: 'SuperDoc v2 provider extensions require a non-empty collaboration.documentId.',
    };
  }
  const roomMode = normalizeRoomMode(candidate.roomMode);
  if (!roomMode) return invalidRoomMode();
  if (Object.prototype.hasOwnProperty.call(candidate, 'providerOptions')) {
    try {
      structuredClone(candidate.providerOptions);
    } catch {
      return {
        ok: false,
        reason: 'invalid-provider-options',
        message: 'SuperDoc v2 provider extension options must be structured-clone-safe.',
      };
    }
  }
  const token =
    typeof candidate.token === 'function'
      ? (candidate.token as () => string | Promise<string>)
      : normalizeNonEmptyString(candidate.token);
  return {
    ok: true,
    target: {
      providerFamily: 'extension',
      adapterId,
      documentId,
      roomMode,
      ...(Object.prototype.hasOwnProperty.call(candidate, 'providerOptions')
        ? { providerOptions: candidate.providerOptions }
        : {}),
      ...(token ? { token } : {}),
    },
  };
}

function resolveLiveblocksFamily(
  candidate: Record<string, unknown>,
  authEndpointBaseUrl?: string,
): V2CollaborationTargetResolution {
  const documentId = normalizeNonEmptyString(candidate.documentId ?? candidate.roomId);
  if (!documentId) {
    return {
      ok: false,
      reason: 'invalid-document-id',
      message:
        'SuperDoc v2 collaboration requires a non-empty collaboration.documentId (or roomId) for the "liveblocks" provider.',
    };
  }
  const publicApiKey = normalizeNonEmptyString(candidate.publicApiKey);
  const roomMode = normalizeRoomMode(candidate.roomMode);
  if (!roomMode) return invalidRoomMode();
  const authEndpointRaw = candidate.authEndpoint;
  const hasAuthEndpoint = typeof authEndpointRaw === 'string' && authEndpointRaw.length > 0;
  if (!publicApiKey && !hasAuthEndpoint) {
    return {
      ok: false,
      reason: 'missing-auth',
      message:
        'SuperDoc v2 Liveblocks collaboration requires exactly one auth mode: a publicApiKey or an authEndpoint. None was provided.',
    };
  }
  if (publicApiKey && hasAuthEndpoint) {
    return {
      ok: false,
      reason: 'mixed-auth',
      message:
        'SuperDoc v2 Liveblocks collaboration accepts exactly one auth mode; pass either publicApiKey or authEndpoint, not both.',
    };
  }
  const baseUrlRaw = candidate.baseUrl;
  const baseUrl = baseUrlRaw === undefined ? undefined : normalizeHttpUrl(baseUrlRaw);
  if (baseUrl === null) {
    return {
      ok: false,
      reason: 'invalid-base-url',
      message: 'SuperDoc v2 Liveblocks collaboration requires baseUrl to be an absolute http(s) URL.',
    };
  }
  const baseUrlOption = baseUrl ? { baseUrl } : {};
  if (publicApiKey) {
    return {
      ok: true,
      target: {
        providerFamily: 'liveblocks',
        documentId,
        roomMode,
        publicApiKey,
        ...baseUrlOption,
      },
    };
  }
  const authEndpoint = normalizeHttpUrl(authEndpointRaw, authEndpointBaseUrl);
  if (!authEndpoint) {
    return {
      ok: false,
      reason: 'invalid-auth-endpoint',
      message: 'SuperDoc v2 Liveblocks collaboration requires a valid http(s) authEndpoint URL (received: <redacted>).',
    };
  }
  return {
    ok: true,
    target: {
      providerFamily: 'liveblocks',
      documentId,
      roomMode,
      authEndpoint,
      ...baseUrlOption,
    },
  };
}

export function resolveV2CollaborationTarget(
  input: ResolveV2CollaborationTargetInput,
): V2CollaborationTargetResolution {
  const { legacyCollaboration, documentType, documentCount, authEndpointBaseUrl } = input;
  const v2Collaboration = readCollaborationConfig(input);

  if (typeof documentCount === 'number' && documentCount > 1) {
    return {
      ok: false,
      reason: 'unsupported-multi-document',
      message: `SuperDoc v2 collaboration supports exactly one document per room; received ${documentCount}.`,
    };
  }
  if (documentType != null && documentType !== DOCX) {
    return {
      ok: false,
      reason: 'unsupported-document-type',
      message: 'SuperDoc v2 collaboration supports DOCX documents only.',
    };
  }

  const hasV2Target = v2Collaboration != null && typeof v2Collaboration === 'object';

  if (!hasV2Target) {
    const family = detectUnsupportedLegacyFamily(legacyCollaboration);
    if (family) {
      const reason: V2CollaborationUnsupportedReason =
        family === 'external-ydoc-provider' ? 'unsupported-legacy-provider' : 'unsupported-provider-family';
      const redactedUrl = redactCollaborationUrl((legacyCollaboration as LegacyCollaborationLike)?.url);
      return {
        ok: false,
        reason,
        message:
          family === 'external-ydoc-provider'
            ? 'SuperDoc v2 collaboration cannot use an external { ydoc, provider } pair. Provide a collaboration ' +
              'target (e.g. { providerType, documentId, url }) instead.'
            : `SuperDoc v2 collaboration does not accept "${family}" through the legacy modules.collaboration block ` +
              `(server: ${redactedUrl}). Configure it as a document.collaboration target ` +
              `({ providerType: "${family}", documentId, ... }) instead.`,
      };
    }
    return {
      ok: false,
      reason: 'missing-target',
      message:
        'SuperDoc v2 collaboration requires a collaboration target ({ documentId, serverUrl } or { providerType, ... }). None was provided.',
    };
  }

  const candidate = v2Collaboration as Partial<DocumentCollaborationConfig> & Record<string, unknown>;

  if (Object.prototype.hasOwnProperty.call(candidate, 'createIfMissing')) {
    return {
      ok: false,
      reason: 'invalid-room-mode',
      message:
        'SuperDoc v2 collaboration createIfMissing has been removed. Use roomMode: "create" for creation or roomMode: "join" for normal opens.',
    };
  }

  if (candidate.ydoc != null || candidate.provider != null) {
    return {
      ok: false,
      reason: 'unsupported-legacy-provider',
      message:
        'SuperDoc v2 collaboration cannot use an external { ydoc, provider } pair. v2 owns its provider; pass a ' +
        'collaboration target ({ providerType, documentId, serverUrl | publicApiKey | authEndpoint }) instead.',
    };
  }

  if (candidate.requireBoundedTransfer !== undefined && typeof candidate.requireBoundedTransfer !== 'boolean') {
    return {
      ok: false,
      reason: 'invalid-bounded-transfer-requirement',
      message: 'SuperDoc v2 collaboration.requireBoundedTransfer must be a boolean.',
    };
  }
  const syncTimeoutMs = normalizeSyncTimeoutMs(candidate.syncTimeoutMs);
  if (syncTimeoutMs === null) {
    return {
      ok: false,
      reason: 'invalid-sync-timeout',
      message:
        'SuperDoc v2 collaboration syncTimeoutMs must be a finite positive number within the JavaScript timer range.',
    };
  }

  const providerType = readProviderType(candidate);

  if (providerType === null || providerType === 'y-websocket') {
    return withSyncOptions(
      resolveWebsocketFamily('y-websocket', candidate),
      syncTimeoutMs,
      candidate.requireBoundedTransfer === true,
    );
  }
  if (providerType === 'hocuspocus') {
    return withSyncOptions(
      resolveWebsocketFamily('hocuspocus', candidate),
      syncTimeoutMs,
      candidate.requireBoundedTransfer === true,
    );
  }
  if (providerType === 'liveblocks') {
    return withSyncOptions(
      resolveLiveblocksFamily(candidate, authEndpointBaseUrl),
      syncTimeoutMs,
      candidate.requireBoundedTransfer === true,
    );
  }
  if (providerType === 'extension') {
    return withSyncOptions(
      resolveProviderExtension(candidate),
      syncTimeoutMs,
      candidate.requireBoundedTransfer === true,
    );
  }

  return {
    ok: false,
    reason: 'unsupported-provider-family',
    message:
      `SuperDoc v2 collaboration does not support the "${providerType}" provider family. ` +
      'Supported families are y-websocket, hocuspocus, liveblocks, and extension.',
  };
}
