# Collaboration server

A starting point for the server that SuperDoc V2 collaboration connects to. Copy this directory into your own
repository, deploy it on your infrastructure, and point SuperDoc at it with `providerType: 'hocuspocus'`.
The guide [Deploy a collaboration server](https://docs.superdoc.dev/editor/collaboration/deploy-a-server)
explains the decisions behind it and covers access checks, room storage, creating, deleting and resetting
rooms, saving DOCX files, adding a server-side agent, and adding bounded transfers to your own Hocuspocus server.

It is a [Hocuspocus](https://tiptap.dev/docs/hocuspocus) server that stores every room, so a room survives a
page refresh, the last person leaving, and a server restart. Without storage, Hocuspocus drops a room as soon
as its last connection closes.

Every connection must carry a token that your access check accepts. The template ships an example check so it
runs securely out of the box. Replace it with a check against your own login system.

It also keeps an up-to-date DOCX of every room. A few seconds after edits stop, and when the last person leaves,
it saves the room as a Word file and hands it to you.

The server only syncs rooms. It does not store or serve your DOCX files. Every editor, including people who
join later, opens the same DOCX from your application together with the room. The creator's file initializes
the room, and a joiner's file is not used for content. Keep the files in your own storage and serve them from
your backend.

## Run it

Requires Node 22.12 or newer and pnpm 11.

pnpm 11 stops before `pnpm start` unless esbuild, which runs the server's TypeScript, may run its install
script. Allow it in your copy's `pnpm-workspace.yaml`, or add the same entry to your existing workspace file:

```bash
printf "allowBuilds:\n  esbuild: true\n" > pnpm-workspace.yaml
pnpm install
export COLLABORATION_AUTH_SECRET="$(openssl rand -hex 32)"
pnpm start
```

The server listens on `ws://127.0.0.1:1234` and stores rooms in `./collaboration-data`.

In a second terminal with the same `COLLABORATION_AUTH_SECRET`, create the document's room from a DOCX, and a
token for a user. The token is valid for an hour:

```bash
pnpm create-room contract-42 ./contract.docx
pnpm token alice contract-42
```

`pnpm token` takes a user ID and the documents the token may open:

```bash
pnpm token alice contract-42,contract-43
pnpm token bob contract-42 --read-only
pnpm token autosave '*'
```

`'*'` opens every document. Use it only for backend services.

Connect SuperDoc to the server with that token:

```ts
new SuperDoc({
  selector: '#editor',
  document: {
    url: '/contract.docx',
    collaboration: {
      providerType: 'hocuspocus',
      serverUrl: 'ws://127.0.0.1:1234',
      documentId: 'contract-42',
      token: () => getTokenFromYourBackend(),
      roomMode: 'join', // after the room exists
    },
  },
});
```

`token` can be a string or a function. SuperDoc calls the function on every connection, including reconnects,
so it can fetch a fresh token.

## Configure it

| Variable                    | Default                  | Purpose                                                               |
| --------------------------- | ------------------------ | --------------------------------------------------------------------- |
| `PORT`                      | `1234`                   | Port to listen on.                                                    |
| `HOST`                      | `127.0.0.1`              | Address to listen on. Use `0.0.0.0` to accept connections from other machines. |
| `COLLABORATION_STORAGE_DIR` | `./collaboration-data`   | Directory for room files. Must be on a persistent disk.               |
| `COLLABORATION_TRANSFER_DIR` | Under the storage directory | Persistent bounded-transfer checkpoint directory owned by this server instance. |
| `COLLABORATION_AUTH_SECRET` | none                     | Signing secret for the example tokens, at least 32 characters. Required unless access checks are off. |
| `COLLABORATION_AUTH`        | `example-token`          | Set to `none` to turn access checks off. Only for a private network: anyone who can reach the server can then open any room. |
| `COLLABORATION_DOCX`        | `autosave`               | Set to `off` to stop saving DOCX files.                               |
| `COLLABORATION_DOCX_DIR`    | `./collaboration-docx`   | Directory for autosaved DOCX files.                                   |
| `COLLABORATION_DOCX_IDLE_MS`| `10000`                  | How long a room must go without edits before it is saved.             |
| `COLLABORATION_SQLITE_FILE` | none                    | Store rooms in this SQLite file instead of `COLLABORATION_STORAGE_DIR`. See [Several processes on one host](#several-processes-on-one-host). |

Room names on the server include SuperDoc's prefix: `documentId: 'contract-42'` arrives as `sd2/v2.1/contract-42`. The server preserves [content-control edits from returning clients](https://docs.superdoc.dev/editor/collaboration/deploy-a-server#preserve-edits-from-returning-clients) when its installed SuperDoc package includes the observer.

## Store rooms elsewhere

The built-in stores append Yjs changes and load the latest checkpoint plus later edits. Run the file store in one
process. The server needs read access to the room directory. Before launch, provision the direct child of any
ancestor with search access and no read access. See [Store rooms](https://docs.superdoc.dev/editor/collaboration/deploy-a-server#store-rooms) for storage and upgrade guidance.

For a database or object store, pass a `RoomStore` from `src/storage/types.ts` as `roomStore` in `server.ts`. `load`
returns the room bytes or `null`, `store` replaces them, and `delete` removes them and succeeds for an absent room.
The custom stores below replace whole room state. Route each room to one process to prevent concurrent overwrites.

### Example: Postgres

With [`pg`](https://node-postgres.com) and one table:

```sql
CREATE TABLE collaboration_rooms (
  name       text PRIMARY KEY,
  state      bytea NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
```

```ts
import pg from 'pg';
import type { RoomStore } from './src/storage/types.ts';

export function createPostgresRoomStore(pool: pg.Pool): RoomStore {
  return {
    async load(roomName) {
      const result = await pool.query('SELECT state FROM collaboration_rooms WHERE name = $1', [roomName]);
      return result.rows[0] ? new Uint8Array(result.rows[0].state) : null;
    },
    async store(roomName, state) {
      await pool.query(
        `INSERT INTO collaboration_rooms (name, state) VALUES ($1, $2)
         ON CONFLICT (name) DO UPDATE SET state = EXCLUDED.state, updated_at = now()`,
        [roomName, Buffer.from(state)],
      );
    },
    async delete(roomName) {
      await pool.query('DELETE FROM collaboration_rooms WHERE name = $1', [roomName]);
    },
  };
}
```

In `server.ts`, replace the file store:

```ts
roomStore: createPostgresRoomStore(new pg.Pool({ connectionString: process.env.DATABASE_URL })),
```

### Example: S3

With [`@aws-sdk/client-s3`](https://www.npmjs.com/package/@aws-sdk/client-s3), one object per room:

```ts
import { DeleteObjectCommand, GetObjectCommand, NoSuchKey, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createHash } from 'node:crypto';
import type { RoomStore } from './src/storage/types.ts';

export function createS3RoomStore(s3: S3Client, bucket: string): RoomStore {
  // Hash the client-supplied room name into a safe, fixed-length key.
  const key = (roomName: string) => `rooms/${createHash('sha256').update(roomName).digest('hex')}.yjs`;

  return {
    async load(roomName) {
      try {
        const object = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key(roomName) }));
        return (await object.Body?.transformToByteArray()) ?? null;
      } catch (error) {
        if (error instanceof NoSuchKey) return null;
        throw error;
      }
    },
    async store(roomName, state) {
      await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key(roomName), Body: state }));
    },
    async delete(roomName) {
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key(roomName) }));
    },
  };
}
```

In `server.ts`:

```ts
roomStore: createS3RoomStore(new S3Client({}), process.env.ROOMS_BUCKET!),
```

### Several processes on one host

Several server processes on **one host** can share rooms through one SQLite file on a local filesystem. This
mode needs Node 22.13 or newer.

```sh
COLLABORATION_SQLITE_FILE=./collaboration-data/rooms.sqlite PORT=1234 pnpm start
COLLABORATION_SQLITE_FILE=./collaboration-data/rooms.sqlite PORT=1235 pnpm start
```

Use an absolute path when the processes have different working directories. Network filesystems, separate
hosts, Redis, and sharing the default `.yjs` file store between processes are outside this mode.

SQLite appends updates under the database write lock with WAL and `synchronous=FULL`. It checks loaded room
revisions every 50 ms and fetches missed updates. Both built-in stores persist room generations across restarts.
Deletion advances the generation and refuses stale writes and reconnects. The server uses generation-fenced
incremental writes. SQLite's plain `store` method refuses writes that cannot identify the generation.
A custom provider sends a random `sdRoomGenerationNonce` connection parameter and retains the
`superdoc-room-storage-v1` generation message that echoes it as its `sdRoomGeneration` reconnect parameter.
A custom server echoes the nonce and refuses room storage messages that peers broadcast.

`waitForStorageCommit` confirms the backing write of the caller's completed edits, including deletions. A compact
receipt confirms coverage of the client's Yjs clocks and delete ranges for the room generation. Initial state arrives
as ordinary Yjs updates. Older peers use whole-room snapshots, so large rooms need compact receipts on both sides. See the [Node SDK storage guide](https://docs.superdoc.dev/agents/automation/node-sdk#await-committed-storage-and-cross-instance-initial-state).

## Check it

```bash
pnpm typecheck
pnpm test
```

The tests start a real server and connect Yjs clients to it. They check that a room keeps its content after its
last client leaves and after the server restarts, that only a valid token for the room's document gets in, and
when DOCX files are saved. The DOCX and agent tests use a stand-in for the Node SDK.
