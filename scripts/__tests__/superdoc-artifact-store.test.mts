import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test, { type TestContext } from 'node:test';

import { isRecord } from '../lib/object-guards.mts';
import {
  ArtifactStoreError,
  computeArtifactContentSetDigest,
  createSuperDocArtifactStore,
  sealArtifactTree,
  verifyArtifactTree,
  type ArtifactPointerWithEnvelope,
  type ArtifactStoreOptions,
  type PromoteOptions,
} from '../superdoc-artifact-store.mts';

async function exists(target: string): Promise<boolean> {
  return Boolean(
    await lstat(target).catch((error: unknown) => {
      if (isRecord(error) && error.code === 'ENOENT') return null;
      throw error;
    }),
  );
}

async function createFixture(t: TestContext, storeOptions: Partial<ArtifactStoreOptions> = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'superdoc-artifact-store-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = createSuperDocArtifactStore({
    root: path.join(root, 'store'),
    lockPollMs: 5,
    lockTimeoutMs: 2_000,
    ...storeOptions,
  });
  return {
    root,
    store,
    destinations: {
      engine: path.join(root, 'compatibility', 'engine-dist'),
      public: path.join(root, 'compatibility', 'public-dist'),
    },
  };
}

type Fixture = Awaited<ReturnType<typeof createFixture>>;

async function createSource(fixture: Fixture, label: string, value: string): Promise<string> {
  const source = path.join(fixture.root, 'sources', `${label}-${randomUUID()}`);
  await mkdir(path.join(source, 'nested', 'empty'), { recursive: true });
  await writeFile(path.join(source, 'value.txt'), `${value}\n`);
  await writeFile(path.join(source, 'nested', 'identity.txt'), `${label}:${value}\n`);
  return source;
}

async function installComponent(fixture: Fixture, label: string, value: string) {
  const sourceRoot = await createSource(fixture, label, value);
  const seal = await sealArtifactTree(sourceRoot);
  const object = await fixture.store.installObject({ sourceRoot, seal });
  return { ...object, sourceRoot };
}

type InstalledComponent = Awaited<ReturnType<typeof installComponent>>;

interface ComponentSet {
  engine: InstalledComponent;
  public: InstalledComponent;
}

async function installSet(fixture: Fixture, version: string): Promise<ComponentSet> {
  return {
    engine: await installComponent(fixture, 'engine', version),
    public: await installComponent(fixture, 'public', version),
  };
}

function componentsFor(set: ComponentSet) {
  return [
    { id: 'engine', objectDigest: set.engine.digest },
    { id: 'public', objectDigest: set.public.digest },
  ];
}

function compatibilityViewsFor(fixture: Fixture) {
  return [
    { id: 'engine-dist', componentId: 'engine', destination: fixture.destinations.engine },
    { id: 'public-dist', componentId: 'public', destination: fixture.destinations.public },
  ];
}

async function promoteSet(
  fixture: Fixture,
  set: ComponentSet,
  options: Omit<PromoteOptions, 'components' | 'compatibilityViews'> = {},
) {
  return fixture.store.promote({
    components: componentsFor(set),
    compatibilityViews: compatibilityViewsFor(fixture),
    ...options,
  });
}

function pointerOf(result: { pointer: ArtifactPointerWithEnvelope | null }): ArtifactPointerWithEnvelope {
  assert.ok(result.pointer);
  return result.pointer;
}

async function readCurrent(fixture: Fixture): Promise<ArtifactPointerWithEnvelope> {
  const pointer = await fixture.store.readCurrentPointer();
  assert.ok(pointer);
  return pointer;
}

async function readVersion(
  fixture: Fixture,
  digest: string,
  options?: { verifyObjects?: boolean },
): Promise<ArtifactPointerWithEnvelope> {
  const pointer = await fixture.store.readPointerVersion(digest, options);
  assert.ok(pointer);
  return pointer;
}

async function readCompatibilitySet(fixture: Fixture) {
  return {
    engine: await readFile(path.join(fixture.destinations.engine, 'value.txt'), 'utf8'),
    public: await readFile(path.join(fixture.destinations.public, 'value.txt'), 'utf8'),
  };
}

async function assertNoTransactionScratch(fixture: Fixture): Promise<void> {
  const parent = path.dirname(fixture.destinations.engine);
  const entries = (await readdir(parent)).filter((entry) => entry.includes('.superdoc-'));
  assert.deepEqual(entries, []);
  assert.equal(await exists(fixture.store.paths.journal), false);
}

test('creates isolated run-scoped staging roots and rejects duplicate run identities', async (t) => {
  const fixture = await createFixture(t);
  const first = await fixture.store.createRun({ runId: 'run-a', producer: 'engine', metadata: { attempt: 1 } });
  const second = await fixture.store.createRun({ runId: 'run-b', producer: 'engine' });

  assert.notEqual(first.root, second.root);
  assert.equal(first.stagingRoot, path.join(fixture.store.paths.runs, 'run-a', 'staging', 'engine'));
  assert.equal(second.stagingRoot, path.join(fixture.store.paths.runs, 'run-b', 'staging', 'engine'));
  await writeFile(path.join(first.stagingRoot, 'only-first.txt'), 'first');
  assert.equal(await exists(path.join(second.stagingRoot, 'only-first.txt')), false);

  await assert.rejects(
    fixture.store.createRun({ runId: 'run-a', producer: 'engine' }),
    (error) => error instanceof ArtifactStoreError && error.code === 'run-exists',
  );
  await fixture.store.discardRun(first);
  assert.equal(await exists(first.root), false);
  assert.equal(await exists(second.root), true);
});

test('exact-tree seals reject symlinks and content-set identity excludes run metadata', async (t) => {
  const fixture = await createFixture(t);
  const source = await createSource(fixture, 'sealed', 'one');
  const seal = await sealArtifactTree(source);

  assert.equal(seal.directories.includes('nested/empty'), true);
  assert.equal((await verifyArtifactTree(source, seal)).digest, seal.digest);
  await writeFile(path.join(source, 'nested', 'late.txt'), 'late');
  await assert.rejects(
    verifyArtifactTree(source, seal),
    (error) => error instanceof ArtifactStoreError && error.code === 'tree-mismatch',
  );

  const symlinked = await createSource(fixture, 'symlinked', 'one');
  await symlink('value.txt', path.join(symlinked, 'alias.txt'));
  await assert.rejects(
    sealArtifactTree(symlinked),
    (error) => error instanceof ArtifactStoreError && error.code === 'tree-symlink',
  );

  const engineDigest = 'a'.repeat(64);
  const publicDigest = 'b'.repeat(64);
  const first = computeArtifactContentSetDigest([
    { id: 'public', objectDigest: publicDigest, runId: 'run-one' },
    { id: 'engine', objectDigest: engineDigest, builtAt: 'yesterday' },
  ]);
  const second = computeArtifactContentSetDigest([
    { id: 'engine', objectDigest: engineDigest, builtAt: 'today' },
    { id: 'public', objectDigest: publicDigest, runId: 'run-two' },
  ]);
  assert.equal(first, second);
});

test('installs verified immutable objects through sibling incoming directories', async (t) => {
  const fixture = await createFixture(t);
  const source = await createSource(fixture, 'engine', 'same');
  const seal = await sealArtifactTree(source);
  const checkpoints: string[] = [];
  const installed = await fixture.store.installObject({
    sourceRoot: source,
    seal,
    checkpoint(name, _detail) {
      checkpoints.push(name);
    },
  });

  assert.equal(installed.root, path.join(fixture.store.paths.objects, seal.digest));
  assert.equal(installed.reused, false);
  assert.deepEqual(checkpoints, [
    'object:after-copy',
    'object:after-verify',
    'object:before-rename',
    'object:after-install',
  ]);
  await writeFile(path.join(source, 'value.txt'), 'source changed\n');
  assert.equal(await readFile(path.join(installed.root, 'value.txt'), 'utf8'), 'same\n');
  assert.equal((await fixture.store.verifyObject(installed.digest)).digest, installed.digest);

  const duplicateSource = await createSource(fixture, 'engine', 'same');
  const duplicate = await fixture.store.installObject({ sourceRoot: duplicateSource });
  assert.equal(duplicate.digest, installed.digest);
  assert.equal(duplicate.reused, true);

  await writeFile(path.join(installed.root, 'unexpected.txt'), 'corruption');
  await assert.rejects(
    fixture.store.verifyObject(installed.digest),
    (error) => error instanceof ArtifactStoreError && error.code === 'object-corrupt',
  );
});

test('failed object installation leaves neither an object nor an incoming directory', async (t) => {
  const fixture = await createFixture(t);
  const source = await createSource(fixture, 'engine', 'failed');
  const seal = await sealArtifactTree(source);

  await assert.rejects(
    fixture.store.installObject({
      sourceRoot: source,
      seal,
      checkpoint(name, _detail) {
        if (name === 'object:before-rename') throw new Error('injected object failure');
      },
    }),
    /injected object failure/u,
  );

  assert.equal(await exists(path.join(fixture.store.paths.objects, seal.digest)), false);
  assert.deepEqual(
    (await readdir(fixture.store.paths.objects)).filter((entry) => entry.startsWith('.incoming-')),
    [],
  );

  await assert.rejects(
    fixture.store.installObject({
      sourceRoot: source,
      seal,
      async checkpoint(name, detail) {
        if (name === 'object:before-rename') {
          await writeFile(path.join(detail.incoming, 'injected-corruption.txt'), 'corrupt');
        }
      },
    }),
    (error) => error instanceof ArtifactStoreError && error.code === 'object-corrupt',
  );
  assert.equal(await exists(path.join(fixture.store.paths.objects, seal.digest)), false);
  assert.deepEqual(
    (await readdir(fixture.store.paths.objects)).filter((entry) => entry.startsWith('.incoming-')),
    [],
  );
});

test('promotes a versioned pointer and matching canonical compatibility views', async (t) => {
  const fixture = await createFixture(t);
  const firstSet = await installSet(fixture, 'v1');
  const first = await promoteSet(fixture, firstSet, { expectedPointerDigest: null });

  assert.equal(pointerOf(first).generation, 1);
  assert.equal(pointerOf(first).previousPointerDigest, null);
  assert.equal(pointerOf(first).contentSetDigest, computeArtifactContentSetDigest(componentsFor(firstSet)));
  assert.deepEqual(await readCompatibilitySet(fixture), { engine: 'v1\n', public: 'v1\n' });

  const secondSet = await installSet(fixture, 'v2');
  const second = await promoteSet(fixture, secondSet, { expectedPointerDigest: pointerOf(first).digest });
  const current = await readCurrent(fixture);

  assert.equal(current.digest, pointerOf(second).digest);
  assert.equal(current.generation, 2);
  assert.equal(current.previousPointerDigest, pointerOf(first).digest);
  assert.equal((await readVersion(fixture, pointerOf(first).digest)).digest, pointerOf(first).digest);
  assert.equal((await readVersion(fixture, pointerOf(second).digest)).digest, pointerOf(second).digest);
  assert.deepEqual(await readCompatibilitySet(fixture), { engine: 'v2\n', public: 'v2\n' });
  assert.equal(await readFile(path.join(firstSet.engine.root, 'value.txt'), 'utf8'), 'v1\n');
  assert.equal(await readFile(path.join(firstSet.public.root, 'value.txt'), 'utf8'), 'v1\n');
  await assertNoTransactionScratch(fixture);
});

test('one installed component cannot select or disturb a partial candidate', async (t) => {
  const fixture = await createFixture(t);
  const firstSet = await installSet(fixture, 'old');
  const first = await promoteSet(fixture, firstSet, { expectedPointerDigest: null });
  const nextEngine = await installComponent(fixture, 'engine', 'new');

  await assert.rejects(
    fixture.store.promote({
      components: [
        { id: 'engine', objectDigest: nextEngine.digest },
        { id: 'public', objectDigest: 'f'.repeat(64) },
      ],
      compatibilityViews: compatibilityViewsFor(fixture),
      expectedPointerDigest: pointerOf(first).digest,
    }),
    (error) => error instanceof ArtifactStoreError && error.code === 'missing-directory',
  );

  assert.equal((await readCurrent(fixture)).digest, pointerOf(first).digest);
  assert.deepEqual(await readCompatibilitySet(fixture), { engine: 'old\n', public: 'old\n' });
  assert.equal((await fixture.store.verifyObject(nextEngine.digest)).digest, nextEngine.digest);
  await assertNoTransactionScratch(fixture);
});

for (const checkpointName of [
  'promotion:after-envelope',
  'compatibility:after-copy',
  'promotion:after-journal',
  'compatibility:after-backup',
  'compatibility:after-switch',
  'promotion:before-pointer',
]) {
  test(`a failure at ${checkpointName} preserves the previous pointer and compatibility set`, async (t) => {
    const fixture = await createFixture(t);
    const firstSet = await installSet(fixture, 'old');
    const first = await promoteSet(fixture, firstSet, { expectedPointerDigest: null });
    const nextSet = await installSet(fixture, 'new');
    let injected = false;

    await assert.rejects(
      promoteSet(fixture, nextSet, {
        expectedPointerDigest: pointerOf(first).digest,
        checkpoint(name, _detail) {
          if (!injected && name === checkpointName) {
            injected = true;
            throw new Error(`injected ${checkpointName}`);
          }
        },
      }),
      new RegExp(`injected ${checkpointName}`, 'u'),
    );

    assert.equal(injected, true);
    assert.equal((await readCurrent(fixture)).digest, pointerOf(first).digest);
    assert.deepEqual(await readCompatibilitySet(fixture), { engine: 'old\n', public: 'old\n' });
    assert.equal((await fixture.store.verifyObject(firstSet.engine.digest)).digest, firstSet.engine.digest);
    assert.equal((await fixture.store.verifyObject(firstSet.public.digest)).digest, firstSet.public.digest);
    await assertNoTransactionScratch(fixture);
  });
}

test('recovery rolls back an interrupted pre-pointer compatibility switch', async (t) => {
  const fixture = await createFixture(t);
  const firstSet = await installSet(fixture, 'old');
  const first = await promoteSet(fixture, firstSet, { expectedPointerDigest: null });
  const nextSet = await installSet(fixture, 'new');

  await assert.rejects(
    promoteSet(fixture, nextSet, {
      expectedPointerDigest: pointerOf(first).digest,
      recoverOnError: false,
      checkpoint(name, _detail) {
        if (name === 'compatibility:after-switch') throw new Error('simulated crash before pointer');
      },
    }),
    /simulated crash before pointer/u,
  );

  assert.equal((await readCurrent(fixture)).digest, pointerOf(first).digest);
  assert.equal(await exists(fixture.store.paths.journal), true);
  const recovered = await fixture.store.recoverPromotion();
  assert.equal(recovered.disposition, 'rolled-back');
  assert.deepEqual(await readCompatibilitySet(fixture), { engine: 'old\n', public: 'old\n' });
  await assertNoTransactionScratch(fixture);
});

test('recovery completes forward after the pointer was durably switched', async (t) => {
  const fixture = await createFixture(t);
  const firstSet = await installSet(fixture, 'old');
  const first = await promoteSet(fixture, firstSet, { expectedPointerDigest: null });
  const nextSet = await installSet(fixture, 'new');

  await assert.rejects(
    promoteSet(fixture, nextSet, {
      expectedPointerDigest: pointerOf(first).digest,
      recoverOnError: false,
      checkpoint(name, _detail) {
        if (name === 'promotion:after-pointer') throw new Error('simulated crash after pointer');
      },
    }),
    /simulated crash after pointer/u,
  );

  const switched = await readCurrent(fixture);
  assert.equal(switched.contentSetDigest, computeArtifactContentSetDigest(componentsFor(nextSet)));
  assert.equal(await exists(fixture.store.paths.journal), true);
  const recovered = await fixture.store.recoverPromotion();
  assert.equal(recovered.disposition, 'completed-forward');
  assert.deepEqual(await readCompatibilitySet(fixture), { engine: 'new\n', public: 'new\n' });
  await assertNoTransactionScratch(fixture);
});

test('an abandoned ownerless promotion lock is recovered before promotion', async (t) => {
  const fixture = await createFixture(t, { orphanedLockMs: 0 });
  const set = await installSet(fixture, 'first');
  await mkdir(fixture.store.paths.lock);

  const promoted = await promoteSet(fixture, set, { expectedPointerDigest: null });

  assert.equal(pointerOf(promoted).generation, 1);
  assert.deepEqual(await readCompatibilitySet(fixture), { engine: 'first\n', public: 'first\n' });
  assert.equal(await exists(fixture.store.paths.lock), false);
});

test('a delayed stale-lock reclaimer cannot remove a replacement live lock', async (t) => {
  const fixture = await createFixture(t, { orphanedLockMs: 0 });
  const winnerSet = await installSet(fixture, 'winner');
  const staleSet = await installSet(fixture, 'stale');
  await mkdir(fixture.store.paths.lock);

  let staleObserved: () => void = () => {};
  const observed = new Promise<void>((resolve) => {
    staleObserved = resolve;
  });
  let resumeStale: () => void = () => {};
  const staleGate = new Promise<void>((resolve) => {
    resumeStale = resolve;
  });
  const staleStore = createSuperDocArtifactStore({
    root: fixture.store.root,
    lockPollMs: 5,
    lockTimeoutMs: 2_000,
    orphanedLockMs: 0,
    async lockCheckpoint(name, _detail) {
      if (name === 'lock:stale-observed') {
        staleObserved();
        await staleGate;
      }
    },
  });

  let winnerLocked: () => void = () => {};
  const locked = new Promise<void>((resolve) => {
    winnerLocked = resolve;
  });
  let releaseWinner: () => void = () => {};
  const winnerGate = new Promise<void>((resolve) => {
    releaseWinner = resolve;
  });
  const winnerStore = createSuperDocArtifactStore({
    root: fixture.store.root,
    lockPollMs: 5,
    lockTimeoutMs: 2_000,
    orphanedLockMs: 0,
  });

  const stalePromotion = staleStore
    .promote({
      components: componentsFor(staleSet),
      compatibilityViews: compatibilityViewsFor(fixture),
      expectedPointerDigest: null,
    })
    .then(
      (value) => ({ value, error: undefined }),
      (error: unknown) => ({ value: undefined, error }),
    );
  await observed;

  const winnerPromotion = winnerStore.promote({
    components: componentsFor(winnerSet),
    compatibilityViews: compatibilityViewsFor(fixture),
    expectedPointerDigest: null,
    async checkpoint(name, _detail) {
      if (name === 'promotion:lock-acquired') {
        winnerLocked();
        await winnerGate;
      }
    },
  });
  await locked;
  const ownerBefore: unknown = JSON.parse(await readFile(path.join(fixture.store.paths.lock, 'owner.json'), 'utf8'));

  resumeStale();
  assert.equal(await Promise.race([stalePromotion.then(() => 'settled'), delay(50, 'waiting')]), 'waiting');
  const ownerAfter: unknown = JSON.parse(await readFile(path.join(fixture.store.paths.lock, 'owner.json'), 'utf8'));
  assert.ok(isRecord(ownerAfter) && isRecord(ownerBefore));
  assert.equal(ownerAfter.token, ownerBefore.token);

  releaseWinner();
  const winner = await winnerPromotion;
  const stale = await stalePromotion;
  assert.equal(stale.error instanceof ArtifactStoreError, true);
  assert.equal(stale.error instanceof ArtifactStoreError ? stale.error.code : undefined, 'stale-promotion');
  assert.equal((await readCurrent(fixture)).digest, pointerOf(winner).digest);
  assert.deepEqual(await readCompatibilitySet(fixture), { engine: 'winner\n', public: 'winner\n' });
  assert.equal(await exists(fixture.store.paths.lock), false);
});

test('a crashed lock reclaimer claim is retired before promotion resumes', async (t) => {
  const fixture = await createFixture(t, { orphanedLockMs: 0 });
  const set = await installSet(fixture, 'recovered');
  await mkdir(fixture.store.paths.lock);

  const reclaim: { claimPath?: string } = {};
  const crashingStore = createSuperDocArtifactStore({
    root: fixture.store.root,
    lockPollMs: 5,
    lockTimeoutMs: 2_000,
    orphanedLockMs: 0,
    lockCheckpoint(name, detail) {
      if (name === 'lock:reclaim-claimed') {
        reclaim.claimPath = detail.claimPath;
        throw new Error('simulated reclaimer crash');
      }
    },
  });
  await assert.rejects(
    crashingStore.promote({
      components: componentsFor(set),
      compatibilityViews: compatibilityViewsFor(fixture),
      expectedPointerDigest: null,
    }),
    /simulated reclaimer crash/u,
  );

  const abandonedClaimPath = reclaim.claimPath;
  assert.ok(abandonedClaimPath);
  const abandonedClaim: unknown = JSON.parse(await readFile(abandonedClaimPath, 'utf8'));
  assert.ok(isRecord(abandonedClaim));
  await writeFile(
    abandonedClaimPath,
    `${JSON.stringify({ ...abandonedClaim, hostname: hostname(), pid: 2_000_000_000 }, null, 2)}\n`,
  );
  const recoveryStore = createSuperDocArtifactStore({
    root: fixture.store.root,
    lockPollMs: 5,
    lockTimeoutMs: 2_000,
    orphanedLockMs: 0,
  });
  const promoted = await recoveryStore.promote({
    components: componentsFor(set),
    compatibilityViews: compatibilityViewsFor(fixture),
    expectedPointerDigest: null,
  });

  assert.equal(pointerOf(promoted).generation, 1);
  assert.deepEqual(await readCompatibilitySet(fixture), { engine: 'recovered\n', public: 'recovered\n' });
  assert.equal(await exists(fixture.store.paths.lock), false);
});

test('a crash after stale-lock quarantine cannot strand the promotion lock', async (t) => {
  const fixture = await createFixture(t, { orphanedLockMs: 0 });
  const set = await installSet(fixture, 'after-quarantine');
  await mkdir(fixture.store.paths.lock);

  const quarantine: { path?: string } = {};
  const crashingStore = createSuperDocArtifactStore({
    root: fixture.store.root,
    lockPollMs: 5,
    lockTimeoutMs: 2_000,
    orphanedLockMs: 0,
    lockCheckpoint(name, detail) {
      if (name === 'lock:stale-quarantined') {
        quarantine.path = detail.quarantinePath;
        throw new Error('simulated crash after quarantine');
      }
    },
  });
  await assert.rejects(
    crashingStore.promote({
      components: componentsFor(set),
      compatibilityViews: compatibilityViewsFor(fixture),
      expectedPointerDigest: null,
    }),
    /simulated crash after quarantine/u,
  );
  assert.equal(await exists(fixture.store.paths.lock), false);
  assert.ok(quarantine.path);
  assert.equal(await exists(quarantine.path), true);

  const recoveryStore = createSuperDocArtifactStore({
    root: fixture.store.root,
    lockPollMs: 5,
    lockTimeoutMs: 2_000,
    orphanedLockMs: 0,
  });
  const promoted = await recoveryStore.promote({
    components: componentsFor(set),
    compatibilityViews: compatibilityViewsFor(fixture),
    expectedPointerDigest: null,
  });
  assert.equal(pointerOf(promoted).generation, 1);
  assert.deepEqual(await readCompatibilitySet(fixture), {
    engine: 'after-quarantine\n',
    public: 'after-quarantine\n',
  });
});

test('a live foreign promotion lock is never reclaimed by orphan aging', async (t) => {
  const fixture = await createFixture(t, {
    lockPollMs: 5,
    lockTimeoutMs: 40,
    orphanedLockMs: 0,
  });
  const set = await installSet(fixture, 'blocked');
  const foreignOwner = {
    schema: 'superdoc-artifact-promotion-lock.v1',
    token: randomUUID(),
    pid: 2_000_000_000,
    hostname: `foreign-${hostname()}`,
    acquiredAt: new Date(0).toISOString(),
  };
  await mkdir(fixture.store.paths.lock);
  await writeFile(path.join(fixture.store.paths.lock, 'owner.json'), `${JSON.stringify(foreignOwner)}\n`);

  await assert.rejects(
    promoteSet(fixture, set, { expectedPointerDigest: null }),
    (error) => error instanceof ArtifactStoreError && error.code === 'promotion-lock-timeout',
  );
  assert.deepEqual(JSON.parse(await readFile(path.join(fixture.store.paths.lock, 'owner.json'), 'utf8')), foreignOwner);
});

test('serialized promotion rejects concurrent and sequential stale promoters without mixing sets', async (t) => {
  const fixture = await createFixture(t);
  const baseSet = await installSet(fixture, 'base');
  const base = await promoteSet(fixture, baseSet, { expectedPointerDigest: null });
  const firstSet = await installSet(fixture, 'winner');
  const staleSet = await installSet(fixture, 'stale');

  let signalLocked: () => void = () => {};
  const locked = new Promise<void>((resolve) => {
    signalLocked = resolve;
  });
  let releaseGate: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });
  const winnerPromise = promoteSet(fixture, firstSet, {
    expectedPointerDigest: pointerOf(base).digest,
    async checkpoint(name, _detail) {
      if (name === 'promotion:lock-acquired') {
        signalLocked();
        await gate;
      }
    },
  });
  await locked;

  const concurrentResult = promoteSet(fixture, staleSet, {
    expectedPointerDigest: pointerOf(base).digest,
  }).then(
    (value) => ({ value, error: undefined }),
    (error: unknown) => ({ value: undefined, error }),
  );
  assert.equal(await Promise.race([concurrentResult.then(() => 'settled'), delay(50, 'waiting')]), 'waiting');
  releaseGate();

  const winner = await winnerPromise;
  const concurrent = await concurrentResult;
  assert.equal(concurrent.error instanceof ArtifactStoreError, true);
  assert.equal(concurrent.error instanceof ArtifactStoreError ? concurrent.error.code : undefined, 'stale-promotion');
  assert.equal((await readCurrent(fixture)).digest, pointerOf(winner).digest);
  assert.deepEqual(await readCompatibilitySet(fixture), { engine: 'winner\n', public: 'winner\n' });

  await assert.rejects(
    promoteSet(fixture, staleSet, { expectedPointerDigest: pointerOf(base).digest }),
    (error) => error instanceof ArtifactStoreError && error.code === 'stale-promotion',
  );
  assert.equal((await readCurrent(fixture)).digest, pointerOf(winner).digest);
  assert.deepEqual(await readCompatibilitySet(fixture), { engine: 'winner\n', public: 'winner\n' });
  await assertNoTransactionScratch(fixture);
});

test('retention keeps current, recent and pinned generations while retiring old object bytes', async (t) => {
  const fixture = await createFixture(t);
  const sets = [];
  const pointers = [];
  for (const version of ['one', 'two', 'three', 'four']) {
    const set = await installSet(fixture, version);
    sets.push(set);
    pointers.push(pointerOf(await promoteSet(fixture, set)));
  }
  await fixture.store.pinPointerVersion(pointers[0].digest);
  const preview = await fixture.store.prune({ keepRecent: 1, minAgeMs: 0 });
  assert.equal(preview.applied, false);
  assert.equal(preview.retainedGenerations, 3);
  assert.equal(preview.reclaimableObjects, 2);
  assert.equal(await exists(sets[1].engine.root), true);

  const applied = await fixture.store.prune({ apply: true, keepRecent: 1, minAgeMs: 0 });
  assert.equal(applied.applied, true);
  assert.equal(await exists(sets[1].engine.root), false);
  assert.equal(await exists(sets[0].engine.root), true);
  assert.equal((await readCurrent(fixture)).digest, pointers[3].digest);
  assert.deepEqual(await readCompatibilitySet(fixture), { engine: 'four\n', public: 'four\n' });
  await assert.rejects(
    fixture.store.readPointerVersion(pointers[1].digest),
    (error) => error instanceof ArtifactStoreError && error.code === 'history-pruned',
  );
  assert.equal((await readVersion(fixture, pointers[1].digest, { verifyObjects: false })).generation, 2);
  assert.equal((await readVersion(fixture, pointers[0].digest)).generation, 1);
  await assert.rejects(
    fixture.store.pinPointerVersion(pointers[1].digest),
    (error) => error instanceof ArtifactStoreError && error.code === 'history-pruned',
  );
  assert.equal((await fixture.store.prune({ apply: true, keepRecent: 1, minAgeMs: 0 })).reclaimableObjects, 0);
});

test('retention preserves shared objects and resumes after deletion is interrupted', async (t) => {
  const fixture = await createFixture(t);
  const shared = await installComponent(fixture, 'public', 'shared');
  const versions = [];
  for (const value of ['old', 'middle', 'current']) {
    const engine = await installComponent(fixture, 'engine', value);
    versions.push({ engine, pointer: pointerOf(await promoteSet(fixture, { engine, public: shared })) });
  }
  await assert.rejects(
    fixture.store.prune({
      apply: true,
      keepRecent: 0,
      minAgeMs: 0,
      checkpoint(name, _detail) {
        if (name === 'retention:after-record') throw new Error('interrupted retention');
      },
    }),
    /interrupted retention/u,
  );
  await assert.rejects(
    fixture.store.readPointerVersion(versions[0].pointer.digest),
    (error) => error instanceof ArtifactStoreError && error.code === 'history-pruned',
  );
  assert.equal(await exists(versions[0].engine.root), true);
  const resumed = await fixture.store.prune({ apply: true, keepRecent: 0, minAgeMs: 0 });
  assert.equal(resumed.reclaimableObjects, 2);
  assert.equal(await exists(versions[0].engine.root), false);
  assert.equal(await exists(shared.root), true);
  assert.equal((await readCurrent(fixture)).digest, versions[2].pointer.digest);
});

test('retention refuses active runs and serializes new run creation with pruning', async (t) => {
  let releasePrune: () => void = () => {};
  let pruneEntered: () => void = () => {};
  const entered = new Promise<void>((resolve) => {
    pruneEntered = resolve;
  });
  const released = new Promise<void>((resolve) => {
    releasePrune = resolve;
  });
  const fixture = await createFixture(t);
  const set = await installSet(fixture, 'current');
  await promoteSet(fixture, set);
  const active = await fixture.store.createRun({ producer: 'engine' });
  await assert.rejects(
    fixture.store.prune({ apply: true, minAgeMs: 0 }),
    (error) => error instanceof ArtifactStoreError && error.code === 'retention-active-run',
  );
  await fixture.store.discardRun(active);

  const pruning = fixture.store.prune({
    apply: true,
    minAgeMs: 0,
    async checkpoint(name, _detail) {
      if (name === 'retention:after-record') {
        pruneEntered();
        await released;
      }
    },
  });
  await entered;
  let created = false;
  const creating = fixture.store.createRun({ producer: 'engine' }).then((run) => {
    created = true;
    return run;
  });
  await delay(30);
  assert.equal(created, false);
  releasePrune();
  await pruning;
  const run = await creating;
  assert.equal(created, true);
  await fixture.store.discardRun(run);
});

test('retention fails closed when a protected object is corrupt', async (t) => {
  const fixture = await createFixture(t);
  const first = await installSet(fixture, 'old');
  await promoteSet(fixture, first);
  const current = await installSet(fixture, 'current');
  await promoteSet(fixture, current);
  await writeFile(path.join(current.engine.root, 'corruption.txt'), 'corrupt');
  await assert.rejects(
    fixture.store.prune({ apply: true, keepRecent: 0, minAgeMs: 0 }),
    (error) => error instanceof ArtifactStoreError && error.code === 'object-corrupt',
  );
  assert.equal(await exists(first.engine.root), true);
  assert.equal(await exists(fixture.store.paths.retention), false);
});

test('retention grace protects recent history and removes old ownerless staging runs', async (t) => {
  const fixture = await createFixture(t);
  const first = await installSet(fixture, 'old');
  await promoteSet(fixture, first);
  const current = await installSet(fixture, 'current');
  await promoteSet(fixture, current);
  const run = await fixture.store.createRun({ producer: 'engine' });
  await writeFile(
    path.join(run.root, 'run.json'),
    JSON.stringify({
      schema: 'superdoc-artifact-run.v1',
      runId: run.runId,
      producer: 'engine',
      createdAt: '2020-01-01T00:00:00.000Z',
    }),
  );

  const preview = await fixture.store.prune({ keepRecent: 0 });
  assert.equal(preview.retainedGenerations, 2);
  assert.deepEqual(preview.staleRuns, [run.runId]);
  assert.equal(preview.reclaimableObjects, 0);
  await fixture.store.prune({ apply: true, keepRecent: 0 });
  assert.equal(await exists(run.root), false);
  assert.equal(await exists(first.engine.root), true);
});

test('retention removes abandoned incoming object copies after the grace window', async (t) => {
  const fixture = await createFixture(t);
  const set = await installSet(fixture, 'current');
  await promoteSet(fixture, set);
  const incoming = path.join(fixture.store.paths.objects, `.incoming-${'a'.repeat(64)}-123-${randomUUID()}`);
  await mkdir(incoming);
  await writeFile(path.join(incoming, 'incomplete.txt'), 'copy interrupted');
  const preview = await fixture.store.prune({ minAgeMs: 0 });
  assert.equal(preview.staleIncomingObjects, 1);
  assert.equal(await exists(incoming), true);
  await fixture.store.prune({ apply: true, minAgeMs: 0 });
  assert.equal(await exists(incoming), false);
  assert.equal((await readCurrent(fixture)).generation, 1);
});
