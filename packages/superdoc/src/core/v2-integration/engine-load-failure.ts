const SUPERDOC_ERROR_PREFIX = 'SuperDoc: ';

export const MISSING_ENGINE_FACTORY_MESSAGE = `${SUPERDOC_ERROR_PREFIX}the DOCX Engine module does not export createSuperDocV2Integration`;

const SECURE_INTEGRATION_DOCS_URL = 'https://docs.superdoc.dev/editor/secure-integration';
const SELF_HOSTED_ENGINE_DOCS_URL = `${SECURE_INTEGRATION_DOCS_URL}#serve-the-editor-from-your-origin`;
const QUICKSTART_DOCS_URL = 'https://docs.superdoc.dev/editor/quickstart';

export type EngineLoadFailureKind =
  | 'network'
  | 'content-security-policy'
  | 'module-resolution'
  | 'syntax'
  | 'version-mismatch'
  | 'loader'
  | 'unknown';

export interface EngineLoadPolicyViolation {
  readonly blockedURI: string;
  readonly effectiveDirective: string;
}

export interface EngineLoadFailure {
  readonly kind: EngineLoadFailureKind;
  readonly url: string | null;
  readonly summary: string;
  readonly action: string;
  readonly docsUrl: string | null;
  readonly error: unknown;
}

interface PolicyViolationWatch {
  readonly violations: readonly EngineLoadPolicyViolation[];
  stop(): void;
}

const FETCH_FAILURE_PATTERNS = [
  /Failed to fetch dynamically imported module/u,
  /error loading dynamically imported module/u,
  /Importing a module script failed/u,
  /is not a valid JavaScript MIME type/u,
  /failed to load DOCX Engine styles/u,
  /Loading (?:CSS )?chunk \S+ failed/u,
  /Failed to load chunk \S+/u,
  /Unable to preload CSS for /u,
];

const BARE_SPECIFIER_PATTERNS = [
  /Failed to resolve module specifier "([^"]+)"/u,
  /The specifier “([^”]+)” was a bare specifier/u,
  /Module name, '([^']+)' does not resolve to a valid URL/u,
];

const MISSING_EXPORT_PATTERNS = [
  /The requested module '([^']+)' does not provide an export named '([^']+)'/u,
  /The requested module '([^']+)' doesn't provide an export named: '([^']+)'/u,
];

const MISSING_BINDING_PATTERN = /Importing binding name '([^']+)' is not found/u;

function readErrorText(error: unknown, field: 'name' | 'message'): string {
  if (typeof error === 'string') return field === 'message' ? error : '';
  if (typeof error !== 'object' || error === null || !(field in error)) return '';
  const value: unknown = Reflect.get(error, field);
  return typeof value === 'string' ? value : '';
}

function findUrl(message: string): string | null {
  const match = message.match(/\b(?:https?|file):\/\/[^\s"'`<>]+/u);
  return match ? match[0].replace(/[.,;:)]+$/u, '') : null;
}

function readOrigin(url: string): string | null {
  try {
    const { origin } = new URL(url);
    return origin === 'null' ? null : origin;
  } catch {
    return null;
  }
}

function isFetchFailure(message: string): boolean {
  return FETCH_FAILURE_PATTERNS.some((pattern) => pattern.test(message));
}

function findBlockingViolation(
  violations: readonly EngineLoadPolicyViolation[],
  url: string | null,
): EngineLoadPolicyViolation | null {
  const failedOrigin = url ? readOrigin(url) : null;
  const candidates = violations.filter((violation) => {
    if (!/^(?:script|style)-src/u.test(violation.effectiveDirective)) return false;
    const blockedOrigin = readOrigin(violation.blockedURI);
    return blockedOrigin !== null && (failedOrigin === null || blockedOrigin === failedOrigin);
  });
  return candidates.find((violation) => violation.blockedURI === url) ?? candidates[0] ?? null;
}

function describePolicyFix(violation: EngineLoadPolicyViolation): string {
  const origin = readOrigin(violation.blockedURI);
  const directive = violation.effectiveDirective;
  const fallbackDirective = directive.replace(/-(?:elem|attr)$/u, '');
  if (fallbackDirective === directive) return `Add ${origin} to the ${directive} directive of your policy.`;
  return `Add ${origin} to ${directive} in your policy, or to ${fallbackDirective} if your policy does not set ${directive}.`;
}

function failure(
  kind: EngineLoadFailureKind,
  error: unknown,
  url: string | null,
  summary: string,
  action: string,
  docsUrl: string | null = null,
): EngineLoadFailure {
  return { kind, url, summary, action, docsUrl, error };
}

function classifyMissingExport(error: unknown, message: string): EngineLoadFailure | null {
  if (message.includes(MISSING_ENGINE_FACTORY_MESSAGE)) {
    return failure(
      'version-mismatch',
      error,
      null,
      'The module loaded as the DOCX Engine does not export createSuperDocV2Integration.',
      'Use the @superdoc/docx-engine version that superdoc depends on, and do not install or alias the engine separately.',
      SELF_HOSTED_ENGINE_DOCS_URL,
    );
  }
  for (const pattern of MISSING_EXPORT_PATTERNS) {
    const match = message.match(pattern);
    if (!match) continue;
    const [, moduleName, exportName] = match;
    return failure(
      'version-mismatch',
      error,
      findUrl(moduleName ?? ''),
      `The DOCX Engine imports "${exportName}" from "${moduleName}", but the loaded copy of that module does not export it.`,
      'Install the dependency versions that superdoc declares, and make sure your bundler resolves a single copy of each.',
    );
  }
  const binding = message.match(MISSING_BINDING_PATTERN)?.[1];
  if (!binding) return null;
  return failure(
    'version-mismatch',
    error,
    null,
    `The DOCX Engine imports "${binding}", but the module it imports from does not export it.`,
    'Install the dependency versions that superdoc declares, and make sure your bundler resolves a single copy of each.',
  );
}

export function classifyEngineLoadFailure(
  error: unknown,
  violations: readonly EngineLoadPolicyViolation[] = [],
): EngineLoadFailure {
  const message = readErrorText(error, 'message');
  const url = findUrl(message);

  if (isFetchFailure(message)) {
    const violation = findBlockingViolation(violations, url);
    if (violation) {
      return failure(
        'content-security-policy',
        error,
        violation.blockedURI,
        violation.blockedURI === url
          ? `Your page's Content Security Policy blocked the DOCX Engine file ${violation.blockedURI}.`
          : `Your page's Content Security Policy blocked ${violation.blockedURI} while the DOCX Engine was loading.`,
        describePolicyFix(violation),
        SECURE_INTEGRATION_DOCS_URL,
      );
    }
    return failure(
      'network',
      error,
      url,
      url
        ? `The browser could not load the DOCX Engine file ${url}.`
        : 'The browser could not load a DOCX Engine file.',
      url
        ? 'Check that the file exists at that URL and that your server sends it with the right Content-Type and CORS headers.'
        : 'Find the failed request in the network panel of your browser developer tools and check that the file exists.',
    );
  }

  for (const pattern of BARE_SPECIFIER_PATTERNS) {
    const specifier = message.match(pattern)?.[1];
    if (!specifier) continue;
    return failure(
      'module-resolution',
      error,
      null,
      `The DOCX Engine imports "${specifier}", and the browser cannot resolve that bare module name.`,
      'Load SuperDoc through a bundler such as Vite or webpack, or use the script-tag build.',
      QUICKSTART_DOCS_URL,
    );
  }

  const missingExport = classifyMissingExport(error, message);
  if (missingExport) return missingExport;

  if (message.startsWith(SUPERDOC_ERROR_PREFIX)) {
    return failure(
      'loader',
      error,
      url,
      `SuperDoc stopped loading the DOCX Engine: ${message.slice(SUPERDOC_ERROR_PREFIX.length)}.`,
      'Check how your page loads SuperDoc and the DOCX Engine, including SUPERDOC_ENGINE_CDN_BASE_URL if you set it.',
      SELF_HOSTED_ENGINE_DOCS_URL,
    );
  }

  if (readErrorText(error, 'name') === 'SyntaxError') {
    return failure(
      'syntax',
      error,
      url,
      url
        ? `The browser could not parse the DOCX Engine JavaScript at ${url}.`
        : 'The browser could not parse the DOCX Engine JavaScript.',
      'Serve the engine files unmodified, with Content-Type: text/javascript; charset=utf-8.',
    );
  }

  return failure(
    'unknown',
    error,
    url,
    message
      ? `The DOCX Engine failed with an error SuperDoc does not recognize: "${message}".`
      : 'The DOCX Engine failed with an error SuperDoc does not recognize.',
    'Check the original error and the network panel of your browser developer tools.',
  );
}

export function describeEngineLoadFailure(engineFailure: EngineLoadFailure): string {
  const docs = engineFailure.docsUrl ? ` See ${engineFailure.docsUrl}` : '';
  return `${engineFailure.summary} ${engineFailure.action}${docs}`;
}

export function watchEngineLoadPolicyViolations(target: EventTarget | null): PolicyViolationWatch {
  const violations: EngineLoadPolicyViolation[] = [];
  if (!target) return { violations, stop: () => undefined };
  const listener = (event: Event): void => {
    if (!('blockedURI' in event) || !('effectiveDirective' in event)) return;
    if ('disposition' in event && event.disposition === 'report') return;
    const { blockedURI, effectiveDirective } = event;
    if (typeof blockedURI !== 'string' || typeof effectiveDirective !== 'string') return;
    violations.push({ blockedURI, effectiveDirective });
  };
  target.addEventListener('securitypolicyviolation', listener);
  return { violations, stop: () => target.removeEventListener('securitypolicyviolation', listener) };
}

export async function explainEngineLoadFailure(
  error: unknown,
  watch: PolicyViolationWatch,
): Promise<EngineLoadFailure> {
  try {
    const message = readErrorText(error, 'message');
    if (isFetchFailure(message) && !findBlockingViolation(watch.violations, findUrl(message))) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    return classifyEngineLoadFailure(error, watch.violations);
  } finally {
    watch.stop();
  }
}
