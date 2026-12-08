import type { PDFDocumentLoadingTask, PDFWorker } from 'superdoc-pdfjs-runtime';

type WorkerAsset = {
  default: string;
  loadInlineWorkerSource?: () => Promise<string>;
};

async function startWorker(url: URL, signal: AbortSignal, inlineSource?: string) {
  signal.throwIfAborted();
  const workerSource =
    inlineSource ?? (url.origin === window.location.origin ? undefined : `import ${JSON.stringify(url.href)};`);
  const objectUrl =
    workerSource === undefined ? undefined : URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  const events = new AbortController();
  let worker: Worker | undefined;
  const dispose = () => {
    events.abort();
    worker?.terminate();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  };

  try {
    const port = new Worker(objectUrl ?? url, { type: 'module' });
    worker = port;
    let failed = false;
    const failure = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true, signal: events.signal });
      port.addEventListener(
        'error',
        (event) => {
          failed = true;
          reject(new Error(event.message || 'PDF.js worker failed to start'));
        },
        { once: true, signal: events.signal },
      );
    });
    const ready = new Promise<void>((resolve) => {
      port.addEventListener(
        'message',
        (event) => {
          if (event.data?.action === 'ready') resolve();
        },
        { signal: events.signal },
      );
    });
    // SD-8792: Choose a working port before PDF.js transfers the document buffer.
    await Promise.race([ready, failure]);
    return {
      port,
      failure,
      get failed() {
        return failed;
      },
      stopMonitoring: () => events.abort(),
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}

async function connectWorker(asset: WorkerAsset, signal: AbortSignal) {
  const url = new URL(asset.default, window.location.href);
  try {
    return await startWorker(url, signal);
  } catch (error) {
    if (signal.aborted || !asset.loadInlineWorkerSource) throw error;
    return startWorker(url, signal, await asset.loadInlineWorkerSource());
  }
}

export async function loadBundledPdfJs() {
  const [pdfJs, workerAsset] = await Promise.all([
    import('superdoc-pdfjs-runtime/build/pdf.mjs'),
    import('superdoc-pdfjs-runtime/build/pdf.worker.min.mjs?url'),
  ]);

  return {
    getDocument(options: { data: ArrayBuffer; useWorkerFetch: false }) {
      const lifecycle = new AbortController();
      let connection: Awaited<ReturnType<typeof connectWorker>> | undefined;
      let pdfWorker: PDFWorker | undefined;
      let loadingTask: PDFDocumentLoadingTask | undefined;
      let disposal: Promise<void> | undefined;

      const promise = (async () => {
        const current = await connectWorker(workerAsset, lifecycle.signal);
        if (lifecycle.signal.aborted) {
          current.dispose();
          throw lifecycle.signal.reason;
        }
        connection = current;
        try {
          pdfWorker = pdfJs.PDFWorker.create({ port: current.port });
          loadingTask = pdfJs.getDocument({ ...options, worker: pdfWorker, disableWorkerRendering: true });
          return await Promise.race([loadingTask.promise, current.failure]);
        } finally {
          current.stopMonitoring();
        }
      })();

      return {
        promise,
        destroy() {
          return (disposal ??= (async () => {
            lifecycle.abort();
            try {
              if (!connection?.failed) await loadingTask?.destroy();
            } finally {
              pdfWorker?.destroy();
              connection?.dispose();
            }
          })());
        },
      };
    },
  };
}
