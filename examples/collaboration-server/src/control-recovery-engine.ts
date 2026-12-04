import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const entry = 'superdoc/collaboration-upgrade-engine';

function isMissingModule(error: unknown): boolean {
  return !!error && typeof error === 'object' && 'code' in error &&
    (error.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED' || error.code === 'ERR_MODULE_NOT_FOUND' || error.code === 'MODULE_NOT_FOUND');
}

export async function loadControlRecoveryEngine() {
  try {
    return await import('superdoc/collaboration-upgrade-engine');
  } catch (error) {
    if (!isMissingModule(error)) throw error;
    try {
      require.resolve(entry);
    } catch (resolutionError) {
      if (isMissingModule(resolutionError)) return undefined;
      throw resolutionError;
    }
    throw error;
  }
}
