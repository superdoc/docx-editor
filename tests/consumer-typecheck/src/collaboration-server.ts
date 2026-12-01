import type { Doc } from 'yjs';
import type { Extension } from '@hocuspocus/server';
import {
  createHocuspocusBoundedTransport,
  type HocuspocusBoundedTransportOptions,
} from 'superdoc/collaboration-server';

declare function store(document: Doc): Promise<void>;

const options = {
  directory: '/var/lib/superdoc/transfers',
  generation(connection) {
    return connection.document.name satisfies string;
  },
  persist: (connection) => store(connection.document),
} satisfies HocuspocusBoundedTransportOptions;

createHocuspocusBoundedTransport(options) satisfies Extension;
// @ts-expect-error A transfer cannot be acknowledged until its backing store confirms the write.
createHocuspocusBoundedTransport({ directory: '/tmp', generation: () => 'generation' });
