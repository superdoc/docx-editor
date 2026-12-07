import { parseArgs } from 'node:util';
import { signExampleToken } from '../src/auth/example-token.ts';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    'read-only': { type: 'boolean', default: false },
    hours: { type: 'string', default: '1' },
    'editor-version': { type: 'string' },
  },
});

const [user, documents] = positionals;
const secret = process.env.COLLABORATION_AUTH_SECRET ?? '';
const hours = Number(values.hours);
if (!user || !documents || secret.length < 32 || !(hours > 0)) {
  console.error('Usage: COLLABORATION_AUTH_SECRET=... pnpm token <user> <documentId[,documentId] | *> [--read-only] [--hours 1] [--editor-version 2.37.0]');
  process.exit(1);
}

console.log(
  signExampleToken(secret, {
    sub: user,
    documents: documents === '*' ? '*' : documents.split(','),
    readOnly: values['read-only'],
    ...(values['editor-version'] && { editorVersion: values['editor-version'], requiresEnrolledRoom: true }),
    exp: Math.floor(Date.now() / 1000) + hours * 3600,
  }),
);
