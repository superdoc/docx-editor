import { SuperDoc } from 'superdoc';
import type { ReviewFinding } from './review-highlights';

declare function renderFindingPanel(findings: readonly ReviewFinding[]): void;
declare function showError(error: unknown): void;

// #region example
import { createReviewFindings, isSupersededRefresh } from './review-highlights';

function showRefreshError(error: unknown): void {
  if (isSupersededRefresh(error)) return;
  renderFindingPanel([]);
  showError(error);
}

const reviewFindings = createReviewFindings({
  onFindingsChanged: renderFindingPanel,
  onFindingsError: showRefreshError,
});

const superdoc = new SuperDoc({
  selector: '#editor',
  document: '/contract.docx',
  extensions: [reviewFindings.extension],
  user: { name: 'Review assistant', email: 'review-assistant@example.com' },
  onReady: ({ superdoc }) => {
    void reviewFindings.refresh(superdoc.activeEditor?.doc).then(renderFindingPanel, showRefreshError);
  },
});
// #endregion

export { superdoc };
