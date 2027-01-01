import { describe, expect, it } from 'vite-plus/test';
import {
  MISSING_ENGINE_FACTORY_MESSAGE,
  classifyEngineLoadFailure,
  describeEngineLoadFailure,
  explainEngineLoadFailure,
  watchEngineLoadPolicyViolations,
  type EngineLoadFailureKind,
} from './engine-load-failure.js';

const ENGINE_URL = 'http://localhost:4501/assets/docx-engine.engine.js';

type ErrorName = 'Error' | 'TypeError' | 'SyntaxError';

function browserError(name: ErrorName, message: string): Error {
  if (name === 'TypeError') return new TypeError(message);
  if (name === 'SyntaxError') return new SyntaxError(message);
  return new Error(message);
}

describe('classifyEngineLoadFailure', () => {
  it.each<[string, ErrorName, string, EngineLoadFailureKind, string | null]>([
    ['Chromium 404', 'TypeError', `Failed to fetch dynamically imported module: ${ENGINE_URL}`, 'network', ENGINE_URL],
    ['Firefox 404', 'TypeError', `error loading dynamically imported module: ${ENGINE_URL}`, 'network', ENGINE_URL],
    ['WebKit 404', 'TypeError', 'Importing a module script failed.', 'network', null],
    [
      'WebKit HTML response',
      'TypeError',
      `'text/html' is not a valid JavaScript MIME type for module script '${ENGINE_URL}'.`,
      'network',
      ENGINE_URL,
    ],
    [
      'engine stylesheet',
      'Error',
      `SuperDoc: failed to load DOCX Engine styles from ${ENGINE_URL}`,
      'network',
      ENGINE_URL,
    ],
    ['webpack chunk', 'Error', `Loading chunk 512 failed.\n(missing: ${ENGINE_URL})`, 'network', ENGINE_URL],
    [
      'webpack CSS chunk',
      'Error',
      'Loading CSS chunk 512 failed.\n(http://localhost:4501/assets/512.css)',
      'network',
      'http://localhost:4501/assets/512.css',
    ],
    [
      'Turbopack chunk',
      'Error',
      'Failed to load chunk /_next/static/chunks/docx-engine.js from module 512',
      'network',
      null,
    ],
    ['Vite CSS preload', 'Error', 'Unable to preload CSS for /assets/docx-engine.css', 'network', null],
    [
      'Chromium bare specifier',
      'TypeError',
      'Failed to resolve module specifier "vue". Relative references must start with either "/", "./", or "../".',
      'module-resolution',
      null,
    ],
    [
      'Firefox bare specifier',
      'TypeError',
      'The specifier “vue” was a bare specifier, but was not remapped to anything. Relative module specifiers must start with “./”, “../” or “/”.',
      'module-resolution',
      null,
    ],
    [
      'WebKit bare specifier',
      'TypeError',
      "Module name, 'vue' does not resolve to a valid URL.",
      'module-resolution',
      null,
    ],
    ['Chromium mis-decoded file', 'SyntaxError', 'Missing initializer in const declaration', 'syntax', null],
    ['Chromium invalid token', 'SyntaxError', 'Invalid or unexpected token', 'syntax', null],
    [
      'Chromium missing export',
      'SyntaxError',
      "The requested module './dep.js' does not provide an export named 'nope'",
      'version-mismatch',
      null,
    ],
    [
      'Firefox missing export',
      'SyntaxError',
      "The requested module 'http://localhost:4501/dep.js' doesn't provide an export named: 'nope'",
      'version-mismatch',
      'http://localhost:4501/dep.js',
    ],
    ['WebKit missing export', 'SyntaxError', "Importing binding name 'nope' is not found.", 'version-mismatch', null],
    ['engine without factory', 'TypeError', MISSING_ENGINE_FACTORY_MESSAGE, 'version-mismatch', null],
    [
      'unsupported CDN URL scheme',
      'TypeError',
      'SuperDoc: unsupported DOCX Engine CDN URL scheme ftp:',
      'loader',
      null,
    ],
    ['unconfigured loader', 'Error', 'SuperDoc: the DOCX Engine loader has not been configured', 'loader', null],
    ['unrecognized', 'TypeError', 'Cannot read properties of undefined', 'unknown', null],
  ])('classifies %s', (_label, name, message, kind, url) => {
    const error = browserError(name, message);
    const failure = classifyEngineLoadFailure(error);
    expect(failure.kind).toBe(kind);
    expect(failure.url).toBe(url);
    expect(failure.error).toBe(error);
  });

  it('keeps non-Error values as the original error', () => {
    expect(classifyEngineLoadFailure(undefined)).toMatchObject({ kind: 'unknown', error: undefined, url: null });
    expect(classifyEngineLoadFailure('offline')).toMatchObject({ kind: 'unknown', error: 'offline' });
  });

  it('attributes a fetch failure to a policy violation on the same origin', () => {
    const error = new TypeError(`Failed to fetch dynamically imported module: ${ENGINE_URL}`);
    const failure = classifyEngineLoadFailure(error, [
      { blockedURI: 'https://unrelated.example.test/widget.js', effectiveDirective: 'script-src-elem' },
      { blockedURI: ENGINE_URL, effectiveDirective: 'script-src-elem' },
    ]);
    expect(failure.kind).toBe('content-security-policy');
    expect(failure.url).toBe(ENGINE_URL);
  });

  it('prefers the violation for the failed file and hedges a violation for another file on its origin', () => {
    const error = new TypeError(`Failed to fetch dynamically imported module: ${ENGINE_URL}`);
    const otherFile = 'http://localhost:4501/widget.js';
    const exact = classifyEngineLoadFailure(error, [
      { blockedURI: otherFile, effectiveDirective: 'script-src-elem' },
      { blockedURI: ENGINE_URL, effectiveDirective: 'script-src-elem' },
    ]);
    expect(exact.summary).toBe(`Your page's Content Security Policy blocked the DOCX Engine file ${ENGINE_URL}.`);

    const sameOrigin = classifyEngineLoadFailure(error, [
      { blockedURI: otherFile, effectiveDirective: 'script-src-elem' },
    ]);
    expect(sameOrigin.summary).toBe(
      `Your page's Content Security Policy blocked ${otherFile} while the DOCX Engine was loading.`,
    );
  });

  it('does not attribute a fetch failure to violations on other origins or for inline code', () => {
    const error = new TypeError(`Failed to fetch dynamically imported module: ${ENGINE_URL}`);
    const failure = classifyEngineLoadFailure(error, [
      { blockedURI: 'https://unrelated.example.test/widget.js', effectiveDirective: 'script-src-elem' },
      { blockedURI: 'inline', effectiveDirective: 'script-src-elem' },
      { blockedURI: 'http://localhost:4501/image.png', effectiveDirective: 'img-src' },
    ]);
    expect(failure.kind).toBe('network');
  });

  it('attributes a URL-less fetch failure to a script or style violation', () => {
    const failure = classifyEngineLoadFailure(new TypeError('Importing a module script failed.'), [
      { blockedURI: ENGINE_URL, effectiveDirective: 'style-src' },
    ]);
    expect(failure.kind).toBe('content-security-policy');
    expect(describeEngineLoadFailure(failure)).toBe(
      `Your page's Content Security Policy blocked ${ENGINE_URL} while the DOCX Engine was loading. Add http://localhost:4501 to the style-src directive of your policy. See https://docs.superdoc.dev/editor/secure-integration`,
    );
  });

  it('ignores violations when the error is not a fetch failure', () => {
    const failure = classifyEngineLoadFailure(new SyntaxError('Invalid or unexpected token'), [
      { blockedURI: ENGINE_URL, effectiveDirective: 'script-src-elem' },
    ]);
    expect(failure.kind).toBe('syntax');
  });
});

describe('describeEngineLoadFailure', () => {
  it.each<[string, unknown, string]>([
    [
      'network',
      new TypeError(`Failed to fetch dynamically imported module: ${ENGINE_URL}`),
      `The browser could not load the DOCX Engine file ${ENGINE_URL}. Check that the file exists at that URL and that your server sends it with the right Content-Type and CORS headers.`,
    ],
    [
      'network without a URL',
      new TypeError('Importing a module script failed.'),
      'The browser could not load a DOCX Engine file. Find the failed request in the network panel of your browser developer tools and check that the file exists.',
    ],
    [
      'module-resolution',
      new TypeError(
        'Failed to resolve module specifier "vue". Relative references must start with either "/", "./", or "../".',
      ),
      'The DOCX Engine imports "vue", and the browser cannot resolve that bare module name. Load SuperDoc through a bundler such as Vite or webpack, or use the script-tag build. See https://docs.superdoc.dev/editor/quickstart',
    ],
    [
      'syntax',
      new SyntaxError('Invalid or unexpected token'),
      'The browser could not parse the DOCX Engine JavaScript. Serve the engine files unmodified, with Content-Type: text/javascript; charset=utf-8.',
    ],
    [
      'version-mismatch from a missing factory',
      new TypeError(MISSING_ENGINE_FACTORY_MESSAGE),
      'The module loaded as the DOCX Engine does not export createSuperDocV2Integration. Use the @superdoc/docx-engine version that superdoc depends on, and do not install or alias the engine separately. See https://docs.superdoc.dev/editor/secure-integration#serve-the-editor-from-your-origin',
    ],
    [
      'version-mismatch from a missing export',
      new SyntaxError("The requested module './vue.js' does not provide an export named 'useModel'"),
      'The DOCX Engine imports "useModel" from "./vue.js", but the loaded copy of that module does not export it. Install the dependency versions that superdoc declares, and make sure your bundler resolves a single copy of each.',
    ],
    [
      'loader',
      new TypeError('SuperDoc: unsupported DOCX Engine CDN URL scheme ftp:'),
      'SuperDoc stopped loading the DOCX Engine: unsupported DOCX Engine CDN URL scheme ftp:. Check how your page loads SuperDoc and the DOCX Engine, including SUPERDOC_ENGINE_CDN_BASE_URL if you set it. See https://docs.superdoc.dev/editor/secure-integration#serve-the-editor-from-your-origin',
    ],
    [
      'unknown',
      new Error('engine exploded'),
      'The DOCX Engine failed with an error SuperDoc does not recognize: "engine exploded". Check the original error and the network panel of your browser developer tools.',
    ],
  ])('explains %s', (_label, error, expected) => {
    expect(describeEngineLoadFailure(classifyEngineLoadFailure(error))).toBe(expected);
  });
});

describe('explainEngineLoadFailure', () => {
  it('waits one task for a violation that arrives after the import rejects', async () => {
    const target = new EventTarget();
    const watch = watchEngineLoadPolicyViolations(target);
    const error = new TypeError(`error loading dynamically imported module: ${ENGINE_URL}`);
    const explained = explainEngineLoadFailure(error, watch);
    target.dispatchEvent(
      Object.assign(new Event('securitypolicyviolation'), {
        blockedURI: ENGINE_URL,
        effectiveDirective: 'script-src-elem',
      }),
    );

    await expect(explained).resolves.toMatchObject({ kind: 'content-security-policy', error });
  });

  it('ignores report-only violations', () => {
    const target = new EventTarget();
    const watch = watchEngineLoadPolicyViolations(target);
    target.dispatchEvent(
      Object.assign(new Event('securitypolicyviolation'), {
        blockedURI: ENGINE_URL,
        effectiveDirective: 'script-src-elem',
        disposition: 'report',
      }),
    );
    watch.stop();

    expect(watch.violations).toEqual([]);
  });

  it('stops listening once the failure is explained', async () => {
    const target = new EventTarget();
    const watch = watchEngineLoadPolicyViolations(target);
    await explainEngineLoadFailure(new SyntaxError('Invalid or unexpected token'), watch);
    target.dispatchEvent(
      Object.assign(new Event('securitypolicyviolation'), {
        blockedURI: ENGINE_URL,
        effectiveDirective: 'script-src-elem',
      }),
    );

    expect(watch.violations).toEqual([]);
  });
});
