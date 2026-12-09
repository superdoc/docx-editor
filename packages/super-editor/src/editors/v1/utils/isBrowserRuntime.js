// @ts-check

/**
 * Whether the code runs in a real browser page.
 *
 * Unlike `canUseDOM`, this is false under a DOM shim: jsdom and happy-dom
 * define `window` and `document`, so server runtimes are detected first. Node
 * and Bun expose `process.versions.node`, and Deno exposes `Deno`. An Electron
 * renderer with Node integration also exposes `process.versions.node`, but it
 * is a browser page and reports `process.type === 'renderer'`. Reads go through
 * the global object because browser bundles may replace the free `process`
 * identifier with a polyfill. Contexts without a window and document, such as
 * workers, count as outside the browser.
 *
 * @param {any} [runtime] - Global object to inspect; defaults to `globalThis`.
 * @returns {boolean}
 */
export const isBrowserRuntime = (runtime = globalThis) => {
  const serverProcess = runtime.process?.versions?.node != null && runtime.process.type !== 'renderer';
  if (serverProcess || typeof runtime.Deno !== 'undefined') return false;
  return typeof runtime.window !== 'undefined' && typeof runtime.document !== 'undefined';
};
