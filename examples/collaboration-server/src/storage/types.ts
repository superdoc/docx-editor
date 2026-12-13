export class RoomStoreInvalidatedError extends Error {}

export interface RoomStore {
  load(roomName: string): Promise<Uint8Array | null>;
  store(roomName: string, state: Uint8Array): Promise<void>;
  delete(roomName: string): Promise<void>;
  coordination?: {
    singleServer?: boolean;
    sharedJournal?: boolean;
    append?(roomName: string, generation: string, revision: number | undefined, update: Uint8Array | null, options?: RoomAppendOptions): Promise<StoredRoom>;
    read(roomName: string, selection?: RoomReadSelection): Promise<StoredRoom>;
    open(roomName: string): Promise<StoredRoom>;
    commit(roomName: string, generation: string, state: Uint8Array): Promise<StoredRoom>;
  };
  creation?: RoomCreationStore;
}

export interface RoomCreationAttempt {
  readonly generation: string;
  readonly attemptId: string;
  readonly sourceSha256: string;
  readonly principal: string;
}

export type RoomCreationOutcome =
  | { readonly status: 'available' | 'staging' | 'occupied' | 'conflict' | 'reset' }
  | { readonly status: 'committed'; readonly commitId: string; readonly generation: string; readonly published: boolean; readonly revision?: number };

export interface RoomCreationStore {
  inspect(roomName: string, attempt: RoomCreationAttempt): Promise<RoomCreationOutcome>;
  reserve(roomName: string, attempt: RoomCreationAttempt): Promise<RoomCreationOutcome>;
  publish(roomName: string, attempt: RoomCreationAttempt, validatedState: Uint8Array): Promise<RoomCreationOutcome>;
  admitLegacyWrite(roomName: string, generation: string): Promise<boolean>;
}

export interface RoomAppendOptions {
  firstLegacyWrite?: boolean;
  requireCurrentRevision?: boolean;
  deferIfBusy?: boolean;
}

export type RoomReadSelection = 'metadata' | { generation: string; revision: number };

export interface StoredRoom {
  readonly revision?: number;
  readonly retryAppend?: true;
  readonly generation: string;
  readonly initialGeneration: boolean;
  readonly state: Uint8Array | null;
}

export interface DocxStore {
  put(documentId: string, docx: Uint8Array): Promise<void>;
}
