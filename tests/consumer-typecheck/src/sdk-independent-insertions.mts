import type { SuperDocDocument } from '../../../packages/sdk/langs/node/dist/index.js';

declare const doc: SuperDocDocument;
await doc.insert({ value: 'Finding', changeMode: 'tracked', trackedInsertionPolicy: 'independent' });
await doc.insert({ value: 'Typing', changeMode: 'tracked', trackedInsertionPolicy: 'fold' });
await doc.insert({ value: 'Normal default', changeMode: 'tracked' });
// @ts-expect-error The public enum rejects unknown insertion policies.
await doc.insert({ value: 'Finding', changeMode: 'tracked', trackedInsertionPolicy: 'separate' });
