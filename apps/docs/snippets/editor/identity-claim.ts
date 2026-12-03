// #region example
import { SuperDoc } from 'superdoc';

declare function fetchClaim(documentId: string, clientId: number): Promise<string>;

const superdoc = new SuperDoc({
  selector: '#editor',
  user: {
    id: 'alex',
    claim: async ({ documentId, clientId }) => fetchClaim(documentId, clientId),
  },
});
// #endregion

export { superdoc };
