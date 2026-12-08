import { SuperDoc, type DocumentCollaborationConfig, type V2CollaborationConfig } from 'superdoc';

const getAccessToken = async (): Promise<string> => 'jwt-current';

const hocuspocusWithRotatingToken: V2CollaborationConfig = {
  providerType: 'hocuspocus',
  documentId: 'contract-42',
  serverUrl: 'wss://collab.example.test',
  token: getAccessToken,
};

const collaboration = {
  providerType: 'extension',
  adapterId: 'app-hocuspocus',
  documentId: 'contract-42',
  providerOptions: { url: 'wss://collab.example.test', tenant: 'acme' },
  token: () => getAccessToken(),
  roomMode: 'join',
} satisfies DocumentCollaborationConfig;

const superdoc = new SuperDoc({
  selector: '#editor',
  document: { url: '/contract.docx', collaboration },
  workerUrls: { collaboration: new URL('./v2-collaboration-provider-extension.worker.js', import.meta.url) },
});

const tokenRefresh = JSON.stringify({ type: 'token-refresh', token: 'jwt-refreshed' });
await superdoc.provider?.sendStateless?.(tokenRefresh);

void hocuspocusWithRotatingToken;
