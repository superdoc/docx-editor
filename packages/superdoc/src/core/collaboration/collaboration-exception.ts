import { parseWriterCompatibilityMessage } from '@superdoc/common/collaboration/writer-compatibility';
import type { SuperDocExceptionCollaborationPayload } from '../types/index.js';

export function createCollaborationException(
  code: string,
  documentId: string | null,
  detail?: string | null,
): SuperDocExceptionCollaborationPayload | null {
  if (
    code === 'collaboration-connection-failed' ||
    code === 'collaboration-writer-update-required' ||
    code === 'collaboration-writer-upgrade-pending'
  ) {
    const admission = parseWriterCompatibilityMessage(detail);
    if (admission) {
      return {
        error: new Error(admission.message),
        code: 'collaboration-access-denied',
        collaborationReason: 'access-denied',
        writerCompatibility:
          admission.reason === 'writer-update-required'
            ? { reason: admission.reason, requiredVersion: admission.version }
            : { reason: admission.reason },
        documentId,
        editor: null,
      };
    }
  }
  let collaborationReason: SuperDocExceptionCollaborationPayload['collaborationReason'];
  let message: string;
  switch (code) {
    case 'collaboration-writer-update-required':
      collaborationReason = 'access-denied';
      message = 'Update SuperDoc to the version required by your host before editing this room.';
      break;
    case 'collaboration-writer-upgrade-pending':
      collaborationReason = 'access-denied';
      message = 'Ask your host when this room can upgrade. Wait for current writers to finish and save.';
      break;
    case 'collaboration-access-denied':
      collaborationReason = 'access-denied';
      message = 'The collaboration server rejected access to this room.';
      break;
    case 'collaboration-connection-failed':
      collaborationReason = 'connection-failed';
      message = 'The collaboration connection failed.';
      break;
    case 'collaboration-sync-timeout':
      collaborationReason = 'sync-timeout';
      message = 'The collaboration room did not finish synchronizing in time.';
      break;
    default:
      return null;
  }
  return {
    error: new Error(message),
    code: `collaboration-${collaborationReason}`,
    collaborationReason,
    documentId,
    editor: null,
  };
}
