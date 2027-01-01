export type V1ConfigOption = { readonly option: string; readonly path: readonly string[]; readonly message: string };

export const V1_CONFIG_OPTIONS: readonly V1ConfigOption[] = [
  {
    option: 'editorExtensions',
    path: ['editorExtensions'],
    message:
      '[SuperDoc] "editorExtensions" is a SuperDoc v1 option, and v2 does not use it. The v2 replacement is "extensions", which works differently. A legacy ProseMirror concept that v2 ignores. Rebuild against `extensions` with `defineSuperDocExtension`; extensions defining custom nodes or marks may have no equivalent. See https://docs.superdoc.dev/editor/custom-ui/review-highlights',
  },
  {
    option: 'modules.collaboration',
    path: ['modules', 'collaboration'],
    message:
      '[SuperDoc] "modules.collaboration" is a SuperDoc v1 option, and v2 does not use it. The v2 replacement is "document.collaboration", which works differently. The preview API uses document.collaboration; released integrations may use the supported v2Collaboration alias. SuperDoc owns the provider and Y.Doc. V2 rooms use a different format and must not be pointed at an existing v1 room. See https://docs.superdoc.dev/editor/migrate-from-v1/overview',
  },
];
