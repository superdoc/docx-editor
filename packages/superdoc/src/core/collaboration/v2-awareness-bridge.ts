import type { AwarenessState, User } from '../types/index.js';

export interface V2AwarenessRemoteActor {
  actorLabel: string;
  displayName?: string | null;
  email?: string | null;
  color?: string | null;
}

export interface V2AwarenessSnapshotLike {
  remoteActors: ReadonlyArray<V2AwarenessRemoteActor>;
}

interface V2AwarenessPayloadCore {
  states: AwarenessState[];
  added: number[];
  removed: number[];
}

export class V2AwarenessIdRegistry {
  #byKey = new Map<string, number>();
  #next = 1;

  idFor(key: string): number {
    const existing = this.#byKey.get(key);
    if (existing !== undefined) return existing;
    const id = this.#next++;
    this.#byKey.set(key, id);
    return id;
  }

  has(key: string): boolean {
    return this.#byKey.has(key);
  }
}

function remoteActorKey(actor: V2AwarenessRemoteActor): string {
  const email = typeof actor.email === 'string' && actor.email.length > 0 ? actor.email : null;
  if (email) return `email:${email}`;
  return `label:${actor.actorLabel}`;
}

function remoteActorToState(actor: V2AwarenessRemoteActor, clientId: number): AwarenessState {
  const name = actor.displayName ?? null;
  const email = actor.email ?? null;
  const state: AwarenessState = { clientId };
  if (name) state.name = name;
  if (email) state.email = email;
  if (typeof actor.color === 'string' && actor.color.length > 0) state.color = actor.color;
  return state;
}

function localUserToState(localUser: User | null | undefined): AwarenessState {
  const state: AwarenessState = { clientId: 0 };
  if (localUser?.id != null) state.id = localUser.id;
  if (localUser?.name != null) state.name = localUser.name;
  if (localUser?.email != null) state.email = localUser.email;
  const color = (localUser as { color?: string } | null | undefined)?.color;
  if (typeof color === 'string' && color.length > 0) state.color = color;
  return state;
}

export function createV2AwarenessDiffer(getLocalUser: () => User | null | undefined) {
  const registry = new V2AwarenessIdRegistry();
  let previousRemoteIds = new Set<number>();

  return {
    registry,
    next(snapshot: V2AwarenessSnapshotLike): V2AwarenessPayloadCore {
      const remoteStates: AwarenessState[] = [];
      const currentRemoteIds = new Set<number>();
      const seenKeys = new Set<string>();

      for (const actor of snapshot.remoteActors) {
        const key = remoteActorKey(actor);
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        const clientId = registry.idFor(key);
        currentRemoteIds.add(clientId);
        remoteStates.push(remoteActorToState(actor, clientId));
      }

      const added: number[] = [];
      for (const id of currentRemoteIds) {
        if (!previousRemoteIds.has(id)) added.push(id);
      }
      const removed: number[] = [];
      for (const id of previousRemoteIds) {
        if (!currentRemoteIds.has(id)) removed.push(id);
      }
      previousRemoteIds = currentRemoteIds;

      return {
        states: [localUserToState(getLocalUser()), ...remoteStates],
        added,
        removed,
      };
    },
  };
}
