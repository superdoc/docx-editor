import assert from 'node:assert/strict';
import test from 'node:test';
import { CANONICAL_PACKAGE_NAME, LEGACY_PACKAGE_NAME } from '../publish-fonts.mts';
import type { PublishFontsOptions } from '../publish-fonts.mts';
import { resumeFontsRelease } from '../resume-fonts-release.mts';
import type { ResumeEffects } from '../resume-fonts-release.mts';

const silent = { log() {} };

interface FakeRegistry {
  published?: boolean;
  canonicalPublished?: boolean;
  deprecated?: string;
  failWith?: string | null;
}

const makeEffects = ({
  published = true,
  canonicalPublished = true,
  deprecated = 'moved',
  failWith = null,
}: FakeRegistry = {}): ResumeEffects & { publishes: PublishFontsOptions[]; lookups: string[] } => {
  const publishes: PublishFontsOptions[] = [];
  const lookups: string[] = [];

  return {
    publishes,
    lookups,
    publish: (options) => {
      publishes.push(options);
    },
    runCapture: (command, args) => {
      const spec = args[1];
      lookups.push(spec);

      if (failWith) {
        throw Object.assign(new Error(failWith), { stderr: failWith });
      }

      const missing = (): never => {
        throw Object.assign(new Error('E404 Not found'), { stderr: 'npm error code E404' });
      };

      const isCanonical = spec.startsWith(`${CANONICAL_PACKAGE_NAME}@`);
      if (isCanonical && !canonicalPublished) missing();
      if (!isCanonical && !published) missing();

      return args[2] === 'deprecated' ? deprecated : '0.2.1';
    },
  };
};

test('a published and deprecated mirror is left alone', () => {
  const effects = makeEffects({ published: true, deprecated: 'moved to @superdoc/fonts' });

  const result = resumeFontsRelease({ version: '0.2.1', effects, logger: silent });

  assert.equal(result.resumed, false);
  assert.equal(result.reason, 'already-complete');
  assert.deepEqual(effects.publishes, []);
});

test('a published mirror with no deprecation notice is resumed', () => {
  const effects = makeEffects({ published: true, deprecated: '' });

  const result = resumeFontsRelease({ version: '0.2.1', distTag: 'next', effects, logger: silent });

  assert.equal(result.resumed, true);
  assert.equal(effects.publishes.length, 1);
  assert.equal(effects.publishes[0].distTag, 'next');
});

test('a missing mirror is republished rather than reported as nothing to do', () => {
  const effects = makeEffects({ published: false });

  const result = resumeFontsRelease({ version: '0.2.1', effects, logger: silent });

  assert.equal(result.resumed, true);
  assert.equal(effects.publishes.length, 1);
});

test('an unreadable mirror is resumed rather than assumed complete', () => {
  for (const failure of ['npm error code E404', 'npm error code E403', 'npm error code EAI_AGAIN']) {
    const effects = makeEffects({ failWith: failure });

    const result = resumeFontsRelease({ version: '0.2.1', effects, logger: silent });

    assert.equal(result.resumed, true, `${failure} should resume`);
    assert.equal(result.reason, 'unreadable');
    assert.equal(effects.publishes.length, 1);
  }
});

test('both package names come from the publisher rather than being restated', () => {
  const effects = makeEffects({ deprecated: 'moved' });

  resumeFontsRelease({ version: '0.2.1', effects, logger: silent });

  const allowed = new Set([`${LEGACY_PACKAGE_NAME}@0.2.1`, `${CANONICAL_PACKAGE_NAME}@0.2.1`]);
  assert.ok(
    effects.lookups.every((spec) => allowed.has(spec)),
    `expected lookups only against the publisher's two names, saw ${effects.lookups.join(', ')}`,
  );
  assert.ok(
    effects.lookups.includes(`${CANONICAL_PACKAGE_NAME}@0.2.1`),
    'the canonical half must be checked, not just the mirror',
  );
});

test('a deprecated mirror over a missing canonical half is resumed', () => {
  const effects = makeEffects({
    published: true,
    deprecated: 'moved to @superdoc/fonts',
    canonicalPublished: false,
  });

  const result = resumeFontsRelease({ version: '0.2.1', effects, logger: silent });

  assert.equal(result.resumed, true);
  assert.equal(effects.publishes.length, 1);
  assert.equal(effects.publishes[0].version, '0.2.1');
});

test('a missing version is rejected', () => {
  assert.throws(() => resumeFontsRelease({ logger: silent }), /version is required/u);
});

test('the resumed publish is bound to the version being repaired', () => {
  const effects = makeEffects({ published: true, deprecated: '' });

  resumeFontsRelease({ version: '0.2.1', distTag: 'next', effects, logger: silent });

  assert.equal(effects.publishes.length, 1);
  assert.equal(effects.publishes[0].version, '0.2.1');
});
