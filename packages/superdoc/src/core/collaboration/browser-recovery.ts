import type { SuperDocCollaborationRecovery } from '../types/index.js';

const RECOVERY_DATABASE = 'superdoc-collaboration-recovery-v1';
const RECOVERY_STORE = 'documents';

export type RecoveryScope = readonly [accountRoomKey: string, documentId: string];

async function openRecoveryDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(RECOVERY_DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(RECOVERY_STORE);
    };
    request.onerror = () => reject(request.error);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Collaboration recovery storage is blocked.'));
    };
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
  });
}

async function recoveryRequest<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openRecoveryDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(RECOVERY_STORE, mode);
      const request = operation(transaction.objectStore(RECOVERY_STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

export async function storeRecoveryDocx(scope: RecoveryScope, copy: SuperDocCollaborationRecovery): Promise<void> {
  await recoveryRequest('readwrite', (store) => store.add(copy, [...scope, copy.id]));
}

export async function listRecoveryDocx(scope: RecoveryScope): Promise<SuperDocCollaborationRecovery[]> {
  const range = IDBKeyRange.bound([...scope, ''], [...scope, '\uffff']);
  const copies = await recoveryRequest<SuperDocCollaborationRecovery[]>('readonly', (store) => store.getAll(range));
  return copies.sort((left, right) => right.createdAt - left.createdAt);
}

export async function deleteRecoveryDocx(scope: RecoveryScope, id: string): Promise<void> {
  await recoveryRequest('readwrite', (store) => store.delete([...scope, id]));
}
