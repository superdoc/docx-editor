# Accessibility

We are working toward [WCAG 2.2](https://www.w3.org/TR/WCAG22/) Level AA for the SuperDoc browser editor and its
built-in interface. SuperDoc does not currently claim conformance, and we have not published an Accessibility
Conformance Report (ACR). We plan to publish one after an independent evaluation.

## What this covers

The document and the editor's built-in interface: the toolbar, menus, dialogs, and comments. It does not cover the
headless SDK, CLI, or MCP server. Your application owns the page around the editor and any interface you build
yourself.

## Main known barriers

- **Text spacing:** document text ignores a reader's spacing overrides, so it can clip or overlap.
- **Reflow:** the default page layout keeps its printed width at narrow widths and high zoom. Your application can
  turn on web layout, which reflows the text.
- **Mouse-only actions:** resizing images and table columns, moving or resizing text boxes, page margins, some ruler
  indents, the move-table button, and Table properties.

[Known limitations](https://docs.superdoc.dev/resources/accessibility/#known-limitations) lists every barrier with its
WCAG criterion and workaround.

## Report a barrier

[Open a bug report](https://github.com/superdoc/docx-editor/issues/new/choose) and start the title with
"Accessibility:". Include your `superdoc` version, your browser and operating system, any assistive technology with
its version, and the steps that hit the barrier.

Issues are public, so do not attach confidential documents. Use a small sample document instead.

## Learn more

- [Accessibility](https://docs.superdoc.dev/resources/accessibility/): status, keyboard reference, and every known
  barrier.
- [Build accessible Editor experiences](https://docs.superdoc.dev/editor/accessibility/): high contrast, alt text,
  testing, and what your application owns.
