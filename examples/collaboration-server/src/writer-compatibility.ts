export interface CollaborationWriterPolicy {
  readonly allowedEditorVersions: readonly string[];
  readonly requiredVersion: string;
}

export interface CollaborationWriterRequest {
  readonly roomName: string;
  readonly documentId: string | null;
  readonly userId: string;
  readonly editorVersion: string | null;
  readonly requiresEnrolledRoom?: boolean;
}

export type CollaborationWriterAccess =
  | { readonly access: 'edit' }
  | {
      readonly access: 'none';
      readonly reason: 'unknown-editor' | 'update-required' | 'upgrade-pending' | 'room-not-enrolled';
      readonly requiredVersion: string | null;
      readonly message: string;
    };

export type ResolveCollaborationWriterPolicy = (
  request: CollaborationWriterRequest,
) => CollaborationWriterPolicy | null | Promise<CollaborationWriterPolicy | null>;

const releasePattern = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

function isEditorRelease(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 64) return false;
  const match = releasePattern.exec(value);
  return match !== null && match[0] === value && !match[1]?.split('.').some(id => /^0\d+$/.test(id));
}

export function isWriterPolicy(value: unknown): value is CollaborationWriterPolicy {
  if (!value || typeof value !== 'object' || !('allowedEditorVersions' in value) || !('requiredVersion' in value)) return false;
  const { allowedEditorVersions, requiredVersion } = value;
  return typeof requiredVersion === 'string' && Array.isArray(allowedEditorVersions) &&
    allowedEditorVersions.includes(requiredVersion) &&
    allowedEditorVersions.every(isEditorRelease);
}

const waitMessage = 'Ask your host when this room can upgrade. Wait for current writers to finish and save.';

export function decideCollaborationWriterAccess(
  policy: CollaborationWriterPolicy | null,
  editorVersion: string | null,
  options: { activeWriterVersions?: Iterable<string | null>; requiresEnrolledRoom?: boolean } = {},
): CollaborationWriterAccess {
  if (policy === null) {
    return options.requiresEnrolledRoom
      ? { access: 'none', reason: 'room-not-enrolled', requiredVersion: null, message: waitMessage }
      : { access: 'edit' };
  }
  if (!isWriterPolicy(policy)) throw new Error('The required editor release must be a qualified version for this room.');
  if (editorVersion === null || !policy.allowedEditorVersions.includes(editorVersion)) {
    return {
      access: 'none',
      reason: editorVersion === null ? 'unknown-editor' : 'update-required',
      requiredVersion: policy.requiredVersion,
      message: `Update SuperDoc to ${policy.requiredVersion} before editing this room.`,
    };
  }
  for (const active of options.activeWriterVersions ?? []) {
    if (active === null || !policy.allowedEditorVersions.includes(active)) {
      return {
        access: 'none',
        reason: 'upgrade-pending',
        requiredVersion: policy.requiredVersion,
        message: waitMessage,
      };
    }
  }
  return { access: 'edit' };
}

interface Writer {
  readonly version: string | null;
  readonly policy: CollaborationWriterPolicy | null;
}

export function createRoomWriterAdmission(resolvePolicy?: ResolveCollaborationWriterPolicy) {
  const rooms = new Map<string, Set<Writer>>();
  return async (request: CollaborationWriterRequest, readOnly: boolean): Promise<(() => void) | undefined> => {
    if (readOnly || (!resolvePolicy && !request.requiresEnrolledRoom)) return;
    const resolved = resolvePolicy ? await resolvePolicy(request) : null;
    const policy = resolved === null ? null : { ...resolved, allowedEditorVersions: [...resolved.allowedEditorVersions] };
    const writers = rooms.get(request.roomName) ?? new Set<Writer>();
    const versions = Array.from(writers, (writer) => writer.version);
    const requireAccess = (decision: CollaborationWriterAccess) => {
      if (decision.access === 'none') {
        throw Object.assign(new Error(decision.message), { reason: decision.message });
      }
    };
    requireAccess(decideCollaborationWriterAccess(policy, request.editorVersion, {
      activeWriterVersions: versions, requiresEnrolledRoom: request.requiresEnrolledRoom,
    }));
    for (const peer of writers) {
      if (peer.policy && (!request.editorVersion || !peer.policy.allowedEditorVersions.includes(request.editorVersion))) {
        requireAccess({ access: 'none', reason: 'upgrade-pending', requiredVersion: policy?.requiredVersion ?? null, message: waitMessage });
      }
    }
    const writer = { version: request.editorVersion, policy };
    writers.add(writer);
    rooms.set(request.roomName, writers);
    return () => {
      writers.delete(writer);
      if (!writers.size && rooms.get(request.roomName) === writers) rooms.delete(request.roomName);
    };
  };
}
