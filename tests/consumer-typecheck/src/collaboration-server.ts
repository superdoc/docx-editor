import type { Doc } from 'yjs';
import type { Extension } from '@hocuspocus/server';
import {
  createHocuspocusBoundedTransport,
  decideCollaborationWriterAccess,
  createHocuspocusRoomCreation,
  repairRoom,
  type HocuspocusBoundedTransportOptions,
  type RoomCreationStore,
  type RoomRepair,
  type RoomRepairFinding,
} from 'superdoc/collaboration-server';
import type { RoomRepair as EngineRoomRepair } from 'superdoc/collaboration-upgrade-engine';

declare function store(document: Doc): Promise<void>;

const options = {
  directory: '/var/lib/superdoc/transfers',
  generation(connection) {
    return connection.document.name satisfies string;
  },
  persist: (connection) => store(connection.document),
} satisfies HocuspocusBoundedTransportOptions;

createHocuspocusBoundedTransport(options) satisfies Extension;
// @ts-expect-error A transfer cannot be acknowledged until its backing store confirms the write.
createHocuspocusBoundedTransport({ directory: '/tmp', generation: () => 'generation' });

declare const roomCreationStore: RoomCreationStore;
const creation = createHocuspocusRoomCreation({
  store: roomCreationStore,
  refresh: async (document) => {
    document.name satisfies string;
  },
  activate(document, generation, update) {
    document.name satisfies string;
    generation satisfies string;
    update satisfies Uint8Array;
  },
});
createHocuspocusBoundedTransport({ ...options, creation }) satisfies Extension;
// @ts-expect-error Atomic creation also requires reservation and legacy first-write admission.
createHocuspocusBoundedTransport({ ...options, creation: { commit: async () => {} } });

const writer = decideCollaborationWriterAccess({ allowedEditorVersions: ['2.37.0'], requiredVersion: '2.37.0' }, null, {
  requiresEnrolledRoom: true,
  activeWriterVersions: ['2.37.0'],
});
if (writer.access === 'none') writer.message satisfies string;

declare const storedRoom: Uint8Array;
const repaired = repairRoom(storedRoom).then((result: RoomRepair) => {
  result.review.forEach((finding: RoomRepairFinding) => finding.reason satisfies string);
  result.applied satisfies readonly string[];
  return result.update ? result.state : undefined;
});
void repaired;

declare const engineRepair: EngineRoomRepair;
engineRepair satisfies RoomRepair;
