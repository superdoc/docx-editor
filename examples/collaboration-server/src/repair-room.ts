const ENGINE = 'superdoc/collaboration-upgrade-engine';

export interface RoomRepairFinding {
  readonly repair: string;
  readonly storyId: string;
  readonly blockId: string | null;
  readonly controlId: string | null;
  readonly reason: string;
  readonly message?: string;
}

export interface RoomRepair {
  readonly status: 'current' | 'repaired' | 'needs-review' | 'not-a-room';
  readonly applied: readonly string[];
  readonly review: readonly RoomRepairFinding[];
  readonly update?: Uint8Array;
  readonly state?: Uint8Array;
  readonly error?: string;
}

export async function repairRoom(state: Uint8Array): Promise<RoomRepair> {
  try {
    const engine: unknown = await import(ENGINE);
    const repair = typeof engine === 'object' && engine !== null ? Reflect.get(engine, 'repairRoom') : undefined;
    if (typeof repair !== 'function') throw new Error(`Install the superdoc release that provides ${ENGINE} with repairRoom.`);
    return await repair(state);
  } catch (error) {
    return { status: 'needs-review', applied: [], review: [], error: error instanceof Error ? error.message : String(error) };
  }
}
