# Custom UI

Use SuperDoc with your own text and image toolbar, comment composer and tracked-change cards. This example owns the Bold button and font-size picker while using SuperDoc's public command and font-option handles. See [Build your first custom control](https://docs.superdoc.dev/editor/custom-ui/controller-setup) for vanilla JavaScript and React setup.

## Run it

With Node 22.12 or newer and pnpm 11, run `pnpm install --ignore-scripts` and `pnpm dev`. Select text, choose **Bold** or a table size, and export the DOCX. The controls are application-owned and use the public command and selection APIs. Open **Try custom tracked-change review and comments** to review a sample document. Open **Image sample**, click a picture, then choose **Crop left 25%**, or edit Width and Height and choose **Resize image**. These synthetic inline and floating pictures retain selection while the application controls take focus.

## Comment with a collaborator

Run `pnpm room` in another terminal. Open `/review-grouping.html?room=example&create` in one window and `/review-grouping.html?room=example` in another. This local server keeps rooms in memory and has no authentication.

Select a word and choose **Comment on selection** or press **Ctrl/Command + Alt + M**. Start a draft, edit another paragraph in the second window, then submit. The comment should appear on the original word in both windows. Repeat with a new draft and replace the selected word in the second window. The example keeps the draft. Reselect the passage, choose **Resume comment**, check the quote and submit again.

## Group tracked changes

- **Adjacent insertions** displays three separate imported Word revisions in one card.
- **Replacement summary** summarizes two local replacements as one sentence-level change. Expand your review by showing, accepting, or rejecting its individual members.
- A later revision by the same reviewer at the same timestamp and a revision by another reviewer remain separate.

Switch to **Individual changes** to see the same review items without the visual grouping. Export the edited document after deciding a change. The group definitions refer to source IDs and paragraph scopes in this synthetic fixture. For your own documents, use application-defined membership and keep the current `{ id, story }` for each action. A visual card does not change the DOCX or declare an atomic decision, and it does not reproduce every Word grouping rule.

## Verify it

```bash
pnpm typecheck
pnpm build
pnpm browsers
pnpm test
```

The browser tests check formatting, both image placements, crop pixels, resizing, selection lifecycle, review decisions after reopening, focus restoration, draft recovery and the exact comment range in the exported DOCX. Peer image coverage lives in the collaboration example.
