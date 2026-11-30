export interface RoomStore {
  load(roomName: string): Promise<Uint8Array | null>;
  store(roomName: string, state: Uint8Array): Promise<void>;
  delete(roomName: string): Promise<void>;
  coordination?: {
    singleServer?: boolean;
    append?(roomName: string, generation: string, revision: number | undefined, update: Uint8Array | null): Promise<StoredRoom>;
    read(roomName: string, selection?: RoomReadSelection): Promise<StoredRoom>;
    open(roomName: string): Promise<StoredRoom>;
    commit(roomName: string, generation: string, state: Uint8Array): Promise<StoredRoom>;
  };
}

export type RoomReadSelection = 'metadata' | { generation: string; revision: number };

export interface StoredRoom {
  readonly revision?: number;
  readonly generation: string;
  readonly initialGeneration: boolean;
  readonly state: Uint8Array | null;
}

export interface DocxStore {
  put(documentId: string, docx: Uint8Array): Promise<void>;
}
