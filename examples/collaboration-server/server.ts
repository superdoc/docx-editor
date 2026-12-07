import { createExampleAuthorize, signExampleToken } from './src/auth/example-token.ts';
import { autosaveUrl, loadConfig, openWriterPolicies, websocketUrl } from './src/config.ts';
import { createCollaborationServer } from './src/create-server.ts';
import { createDocxAutosave } from './src/docx/autosave.ts';
import { createFileDocxStore } from './src/storage/file-docx.ts';
import { createFileRoomStore } from './src/storage/file.ts';

const config = loadConfig();
const auth = config.auth;
const policyFile = process.env.COLLABORATION_WRITER_POLICIES_FILE;
const autosaveEditor = process.env.COLLABORATION_AUTOSAVE_EDITOR_VERSION;
const roomStore = process.env.COLLABORATION_SQLITE_FILE
  ? await (await import('./src/storage/sqlite.ts')).createSqliteRoomStore(process.env.COLLABORATION_SQLITE_FILE)
  : createFileRoomStore(config.storageDirectory);
const writerPolicies = await openWriterPolicies(config.storageDirectory, policyFile, {
  authenticated: auth.mode !== 'none',
  singleAdmissionOwner: !roomStore.coordination || roomStore.coordination.singleServer === true,
  autosave: config.docx.mode === 'autosave' ? {
    editorVersion: autosaveEditor,
    legacyEditorVersion: process.env.COLLABORATION_LEGACY_AUTOSAVE_EDITOR_VERSION,
  } : undefined,
});

const docxAutosave =
  config.docx.mode === 'off'
    ? null
    : createDocxAutosave({
        serverUrl: autosaveUrl(config),
        docxStore: createFileDocxStore(config.docx.directory),
        idleMs: config.docx.idleMs,
        token:
          auth.mode === 'none'
            ? undefined
            : () =>
                signExampleToken(auth.secret, {
                  sub: 'docx-autosave',
                  documents: '*',
                  editorVersion: autosaveEditor,
                  exp: Math.floor(Date.now() / 1000) + 300,
                }),
      });

const server = createCollaborationServer({
  port: config.port,
  host: config.host,
  roomStore,
  boundedTransferDirectory: config.boundedTransferDirectory,
  writerCompatibility: writerPolicies.enabled ? ({ roomName }) => writerPolicies.policyFor(roomName) : undefined,
  authorize: auth.mode === 'none' ? null : createExampleAuthorize(auth.secret),
  docxAutosave,
});

if (policyFile !== undefined) {
  let reload = Promise.resolve();
  process.on('SIGHUP', () => {
    reload = reload.then(async () => {
      await writerPolicies.reload();
      console.log('Room writer policies reloaded.');
    }).catch((error: unknown) => console.error('Room writer policies retained:', error));
  });
}
await server.listen();
console.log(`Collaboration server listening on ${websocketUrl(config.host, config.port)} (Node PID ${process.pid})`);
console.log(`Rooms are stored in ${config.storageDirectory}`);
if (config.docx.mode === 'autosave') console.log(`DOCX files are saved to ${config.docx.directory}`);
if (auth.mode === 'none') console.warn('Access checks are off. Anyone who can reach this server can open any room.');

const stop = async () => {
  try {
    await server.stop();
    if ('close' in roomStore && typeof roomStore.close === 'function') roomStore.close();
    process.exit(0);
  } catch (error) {
    console.error('Collaboration server shutdown failed:', error);
    process.exit(1);
  }
};

process.once('SIGINT', () => void stop());
process.once('SIGTERM', () => void stop());
