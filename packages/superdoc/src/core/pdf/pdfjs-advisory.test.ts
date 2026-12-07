import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { createWarnOnce } from '../../helpers/deprecation.js';
import { warnIfVulnerableHostPdfJs } from './pdfjs-advisory.js';

afterEach(() => {
  vi.restoreAllMocks();
});

const spyWarn = () => vi.spyOn(console, 'warn').mockImplementation(() => {});

describe('warnIfVulnerableHostPdfJs', () => {
  it.each(['5.6.83', '5.7.284', '6.0.227', '6.2.107'])('warns once for affected PDF.js %s', (version) => {
    const warn = spyWarn();
    const warnOnce = createWarnOnce();

    warnIfVulnerableHostPdfJs({ version }, warnOnce);
    warnIfVulnerableHostPdfJs({ version }, warnOnce);

    expect(warn).toHaveBeenCalledTimes(1);
    const message = String(warn.mock.calls[0]?.[0]);
    expect(message).toBe(
      `[SuperDoc] modules.pdf.pdfLib is PDF.js ${version}, which is affected by GHSA-hq66-cqwq-w95j ` +
        '(arbitrary JavaScript execution when opening a malicious PDF). Upgrade pdfjs-dist to 6.2.108 or later. ' +
        'If you set the worker URL yourself (modules.pdf.workerSrc or GlobalWorkerOptions.workerSrc), ' +
        'point it at the worker from the same version.',
    );
  });

  it.each(['5.4.296', '5.4.624', '5.5.207', '5.6.82', '6.2.108', '6.5.438', '7.0.0'])(
    'does not warn for PDF.js %s',
    (version) => {
      const warn = spyWarn();

      warnIfVulnerableHostPdfJs({ version }, createWarnOnce());

      expect(warn).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['a module without a version', {}],
    ['a non-string version', { version: 6 }],
    ['an unparseable version', { version: 'next' }],
    ['no pdfLib', undefined],
    ['a null pdfLib', null],
  ])('does not warn for %s', (_label, pdfLib) => {
    const warn = spyWarn();

    warnIfVulnerableHostPdfJs(pdfLib, createWarnOnce());

    expect(warn).not.toHaveBeenCalled();
  });
});
