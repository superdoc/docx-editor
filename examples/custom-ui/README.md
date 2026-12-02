# Custom UI

Keep the SuperDoc canvas and replace its built-in toolbar with one application-owned Bold button.

The toolbar example implements one control. The review example shows how a Custom UI can also organize revisions visually.

## Run it

Requires Node 22.12 or newer and pnpm 11.

```bash
pnpm install --ignore-scripts
pnpm dev
```

Select text, choose **Bold**, and export the DOCX. Follow **Try custom tracked-change grouping** from the home page to open the review example.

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

Browser tests exercise the real editor, verify the application-owned formatting command, switch review views, and confirm that an individual decision survives DOCX export and reopening while the other changes remain open.

See [Build your first custom control](https://docs.superdoc.dev/editor/custom-ui/controller-setup) for the Vanilla and
React setup.
