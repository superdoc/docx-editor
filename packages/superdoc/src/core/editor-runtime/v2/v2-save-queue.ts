export function createV2SaveQueue<Options, Result>(save: (options?: Options) => Promise<Result>) {
  let pending: Promise<void> | null = null;
  return (options?: Options): Promise<Result> => {
    const previous = pending;
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    pending = current;
    const run = async () => {
      try {
        return await save(options);
      } finally {
        if (pending === current) pending = null;
        release();
      }
    };
    return previous ? previous.then(run) : run();
  };
}
