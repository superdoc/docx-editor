import { Session } from 'node:inspector/promises';
import { setImmediate } from 'node:timers/promises';

export async function collectGarbage(): Promise<void> {
  const session = new Session();
  session.connect();
  try {
    for (let turn = 0; turn < 5; turn += 1) {
      await setImmediate();
      await session.post('HeapProfiler.collectGarbage');
    }
  } finally {
    session.disconnect();
  }
}
