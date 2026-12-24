import { Server } from '@hocuspocus/server';

const port = 1254 + Number(process.env.VITE_SUPERDOC_EXAMPLE_PORT_OFFSET ?? 0);
const server = Server.configure({ address: '127.0.0.1', port });
await server.listen();
process.once('SIGINT', () => server.destroy());
process.once('SIGTERM', () => server.destroy());
