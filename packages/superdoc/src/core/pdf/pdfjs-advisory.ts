import type { WarnOnce } from '../../helpers/deprecation.js';

const ADVISORY = 'GHSA-hq66-cqwq-w95j';
const FIRST_AFFECTED: Version = [5, 6, 83];
const FIRST_PATCHED: Version = [6, 2, 108];

type Version = [number, number, number];

const parseVersion = (value: unknown): Version | null => {
  if (typeof value !== 'string') return null;
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(value);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
};

const compareVersions = (left: Version, right: Version): number =>
  left[0] - right[0] || left[1] - right[1] || left[2] - right[2];

const readVersion = (pdfLib: unknown): unknown =>
  (typeof pdfLib === 'object' || typeof pdfLib === 'function') && pdfLib !== null && 'version' in pdfLib
    ? pdfLib.version
    : undefined;

/**
 * Warns once per warner when a host-supplied PDF.js is in the range affected by
 * GHSA-hq66-cqwq-w95j (>=5.6.83 <6.2.108). An unreadable version does not warn.
 * The advice keeps pdfLib: the standalone PDF viewer requires it.
 */
export function warnIfVulnerableHostPdfJs(pdfLib: unknown, warnOnce: WarnOnce): void {
  const version = readVersion(pdfLib);
  const parsed = parseVersion(version);
  if (!parsed || compareVersions(parsed, FIRST_AFFECTED) < 0 || compareVersions(parsed, FIRST_PATCHED) >= 0) return;
  warnOnce(
    `pdfjs-advisory:${ADVISORY}`,
    `[SuperDoc] modules.pdf.pdfLib is PDF.js ${String(version)}, which is affected by ${ADVISORY} ` +
      '(arbitrary JavaScript execution when opening a malicious PDF). Upgrade pdfjs-dist to 6.2.108 or later. ' +
      'If you set the worker URL yourself (modules.pdf.workerSrc or GlobalWorkerOptions.workerSrc), ' +
      'point it at the worker from the same version.',
  );
}
