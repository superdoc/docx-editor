import {
  SuperDoc,
  type Config,
  type SuperDocCollaborationSessionState,
  type SuperDocCollaborationSessionChangePayload,
  type SuperDocCollaborationScope,
  type SuperDocCollaborationConnectionChangePayload,
  type SuperDocCollaborationConnectionKind,
  type SuperDocCollaborationConnectionState,
} from 'superdoc';

// SD-4997: v2 collaboration transport loss and recovery are observable.
const config = {
  selector: '#editor',
  collaborationRecoveryKey: 'account-opaque-room-key',
  document: {
    url: '/agreement.docx',
    collaboration: { providerType: 'hocuspocus', documentId: 'agreement', serverUrl: 'wss://collab.example.com' },
  },
  onCollaborationSessionChange(payload) {
    const change: SuperDocCollaborationSessionChangePayload = payload;
    if (!change.session) return;
    const session: SuperDocCollaborationSessionState = change.session;
    const scope: SuperDocCollaborationScope = session.scope;
    const connectionId: string = session.connectionId;
    const state: SuperDocCollaborationConnectionState = session.state;
    const documentId: string = session.documentId;
    const owner: SuperDoc = change.superdoc;
    void [scope, connectionId, state, documentId, owner];
  },
  onCollaborationConnectionChange(payload) {
    const change: SuperDocCollaborationConnectionChangePayload = payload;
    const documentId: string = change.documentId;
    const state: SuperDocCollaborationConnectionState = change.state;
    const previousState: SuperDocCollaborationConnectionState | null = change.previousState;
    const kind: SuperDocCollaborationConnectionKind = change.kind;
    const detail: string | null = change.detail;
    const owner: SuperDoc = change.superdoc;
    if (kind === 'lost' || kind === 'reconnecting') void owner;
    // @ts-expect-error `disconnected` is internal; clients see `degraded`.
    const internal: SuperDocCollaborationConnectionState = 'disconnected';
    void [documentId, state, previousState, detail, internal];
  },
} satisfies Config;

const superdoc = new SuperDoc(config);
superdoc.on('collaboration-connection-change', (payload) => {
  const recovered: boolean = payload.kind === 'recovered';
  void recovered;
});

type CurrentConnection = ReturnType<SuperDoc['getCollaborationConnectionState']>;
const current: CurrentConnection = superdoc.getCollaborationConnectionState();
const expected: SuperDocCollaborationConnectionChangePayload | null = current;
// @ts-expect-error The getter can return null before any v2 room reports state.
const nonNull: SuperDocCollaborationConnectionChangePayload = current;

const allKinds: SuperDocCollaborationConnectionKind[] = ['initial', 'lost', 'reconnecting', 'recovered', 'failed'];

void [expected, nonNull, allKinds];

superdoc.on('collaboration-session-change', ({ session, superdoc: owner }) => {
  if (!session) return;
  const scope: SuperDocCollaborationScope = session.scope;
  const current: SuperDocCollaborationSessionState | null = owner.getCollaborationSessionState();
  void [scope, current];
});
const sessionState: ReturnType<SuperDoc['getCollaborationSessionState']> = superdoc.getCollaborationSessionState();
const sessionExpected: SuperDocCollaborationSessionState | null = sessionState;
void sessionExpected;

const latestCopy: ReturnType<SuperDoc['getCollaborationRecovery']> = superdoc.getCollaborationRecovery();
const recovery: Promise<Blob | null> = latestCopy;
const listedCopies: ReturnType<SuperDoc['listCollaborationRecoveries']> = superdoc.listCollaborationRecoveries();
const copies: Promise<Array<{ id: string; createdAt: number; file: Blob }>> = listedCopies;
const discardArgs: Parameters<SuperDoc['discardCollaborationRecovery']> = ['copy-id'];
const [copyId]: [string] = discardArgs;
const removal: Promise<void> = superdoc.discardCollaborationRecovery(copyId);
void [recovery, copies, removal];
