import type {
  CollaborationOperation,
  CollaborationSuggestionHistoryEvidence,
  CollaborationUndoEvidence,
} from 'superdoc/collaboration-validation';

interface SavedAuthority {
  snapshot: number[];
  owners: [string, string][];
  history: [string, CollaborationSuggestionHistoryEvidence][];
  inverses: [string, CollaborationUndoEvidence][];
}

export class SuggestionHistoryStore {
  readonly owners = new Map<string, string>();
  readonly history = new Map<string, CollaborationSuggestionHistoryEvidence>();
  readonly inverses = new Map<string, CollaborationUndoEvidence>();

  private readonly persist: (serialized: string) => undefined;
  constructor(persist: (serialized: string) => undefined) { this.persist = persist; }

  restore(serialized: string): Uint8Array {
    const saved: SavedAuthority = JSON.parse(serialized);
    this.replace(this.owners, saved.owners);
    this.replace(this.history, saved.history);
    this.replace(this.inverses, saved.inverses);
    return Uint8Array.from(saved.snapshot);
  }

  commit(snapshot: Uint8Array, operations: readonly CollaborationOperation[], subject: string): void {
    const owners = new Map(this.owners);
    const history = new Map(this.history);
    const inverses = new Map(this.inverses);
    for (const op of operations) {
      if (op.actor.id !== subject) throw new Error('Authenticated actor mismatch');
      if (op.kind !== 'suggestion') continue;
      if (op.story) throw new Error('Use a separate story authority');
      const key = op.blockId + '|' + op.target.id;
      const ownerKey = 'main|' + key;
      const owner = owners.get(ownerKey);
      if (op.action === 'create') {
        if (owner) throw new Error('Suggestion already has an owner');
        owners.set(ownerKey, subject);
        inverses.delete(key);
      } else {
        if (op.action === 'extend') throw new Error('Use the tracked-text continuation adapter');
        if (op.target.ownerId !== owner) throw new Error('Committed owner mismatch');
        if (op.action !== 'accept' && op.action !== 'reject' && owner !== subject)
          throw new Error('Only the owner can change suggestion history');
        if (op.action === 'undo') {
          if (!op.inverse || op.inverse.subject !== subject || op.inverse.reviewId !== op.target.reviewId ||
              op.inverse.clientId !== op.actor.clientId) throw new Error('Missing bound inverse');
          inverses.set(key, op.inverse);
        } else if (op.action === 'redo') {
          if (!inverses.has(key)) throw new Error('Missing committed Undo');
          inverses.delete(key);
        } else if (op.action === 'withdraw' || op.action === 'accept' || op.action === 'reject') {
          inverses.delete(key);
          owners.delete(ownerKey);
        } else throw new Error('Unsupported suggestion continuation');
      }
      history.delete(key);
      if (op.historyEvidence) history.set(key, op.historyEvidence);
    }
    const serialized = JSON.stringify({ snapshot: Array.from(snapshot), owners: [...owners], history: [...history], inverses: [...inverses] } satisfies SavedAuthority);
    const result: unknown = this.persist(serialized);
    if (result !== undefined) throw new Error('Storage callback must complete synchronously');
    this.replace(this.owners, owners);
    this.replace(this.history, history);
    this.replace(this.inverses, inverses);
  }

  private replace<T>(target: Map<string, T>, source: Iterable<readonly [string, T]>): void {
    target.clear();
    for (const [key, value] of source) target.set(key, value);
  }
}
