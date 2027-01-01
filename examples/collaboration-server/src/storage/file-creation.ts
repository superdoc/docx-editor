import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { RoomCreationAttempt, RoomCreationOutcome } from './types.ts';

const RESERVATION_MS = 24 * 60 * 60 * 1_000;
const LEGACY_LEASE_MS = 5 * 60 * 1_000;
const legacyAdmissions = new Map<string, { generation: string; timer: NodeJS.Timeout }>();

interface FileReservation extends RoomCreationAttempt {
  expiresAt: number;
  commit?: { id: string; revision: number; bytes: number };
}

function sameAttempt(a: RoomCreationAttempt, b: RoomCreationAttempt) {
  return a.attemptId === b.attemptId && a.principal === b.principal && a.sourceSha256 === b.sourceSha256;
}

export function releaseLegacyAdmission(file: string) {
  const current = legacyAdmissions.get(file);
  if (current) clearTimeout(current.timer);
  legacyAdmissions.delete(file);
}

export async function fileCreation(
  file: string,
  names: string[],
  generation: string,
  write: (filename: string, state: Uint8Array) => Promise<void>,
) {
  const marker = path.join(file, 'creation');
  let reservation: FileReservation | undefined;
  if (names.includes('creation')) {
    const saved: FileReservation = JSON.parse(await readFile(marker, 'utf8'));
    if (
      typeof saved?.generation !== 'string' ||
      typeof saved.attemptId !== 'string' ||
      typeof saved.sourceSha256 !== 'string' ||
      typeof saved.principal !== 'string' ||
      !Number.isFinite(saved.expiresAt) ||
      (saved.commit !== undefined &&
        (typeof saved.commit?.id !== 'string' ||
          !Number.isSafeInteger(saved.commit.revision) ||
          saved.commit.revision < 1 ||
          !Number.isSafeInteger(saved.commit.bytes) ||
          saved.commit.bytes <= 2))
    ) {
      throw new Error('Invalid file room creation record.');
    }
    if (saved.generation === generation) reservation = saved;
  }
  const seedName = generation.replace('initial:', '') + '.prepared';
  const activeReservation = () =>
    reservation !== undefined && !reservation.commit && reservation.expiresAt > Date.now();
  const writeReservation = (value: FileReservation) => write(marker, Buffer.from(JSON.stringify(value)));
  function inspect(attempt: RoomCreationAttempt, occupied: boolean): RoomCreationOutcome {
    if (generation !== attempt.generation) return { status: 'reset' };
    if (reservation && sameAttempt(reservation, attempt)) {
      if (reservation.commit)
        return {
          status: 'committed',
          generation,
          commitId: reservation.commit.id,
          revision: reservation.commit.revision,
          published: false,
        };
      if (occupied) return { status: 'occupied' };
      if (activeReservation()) return { status: 'staging' };
      return { status: legacyAdmissions.get(file)?.generation === generation ? 'conflict' : 'available' };
    }
    if (occupied || reservation?.commit) return { status: 'occupied' };
    if (
      activeReservation() ||
      reservation?.attemptId === attempt.attemptId ||
      legacyAdmissions.get(file)?.generation === generation
    )
      return { status: 'conflict' };
    return { status: 'available' };
  }
  return {
    recorded: reservation !== undefined,
    commit: reservation?.commit,
    seedName,
    inspect,
    async reserve(attempt: RoomCreationAttempt, occupied: boolean): Promise<RoomCreationOutcome> {
      const outcome = inspect(attempt, occupied);
      if (outcome.status !== 'available' && outcome.status !== 'staging') return outcome;
      await writeReservation({ ...attempt, expiresAt: Date.now() + RESERVATION_MS });
      return { status: 'staging' };
    },
    async publish(
      attempt: RoomCreationAttempt,
      occupied: boolean,
      revision: number,
      update: Uint8Array,
    ): Promise<RoomCreationOutcome> {
      const outcome = inspect(attempt, occupied);
      if (outcome.status !== 'staging') return outcome;
      if (update.byteLength <= 2) throw new Error('A complete creation requires a nonempty room update.');
      const commit = { id: randomUUID(), revision: revision + 1, bytes: update.byteLength };
      await write(path.join(file, seedName), update);
      await writeReservation({ ...attempt, expiresAt: reservation!.expiresAt, commit });
      return { status: 'committed', generation, commitId: commit.id, revision: commit.revision, published: true };
    },
    admitLegacy(requested: string, occupied: boolean) {
      if (generation !== requested) return false;
      if (occupied) return false;
      if (activeReservation() || reservation?.commit) return false;
      releaseLegacyAdmission(file);
      const timer = setTimeout(() => legacyAdmissions.delete(file), LEGACY_LEASE_MS).unref();
      legacyAdmissions.set(file, { generation, timer });
      return true;
    },
    acceptsPendingLegacyWrite: !activeReservation() && !reservation?.commit,
  };
}
