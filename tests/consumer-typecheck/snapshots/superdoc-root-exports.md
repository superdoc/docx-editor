# superdoc root export inventory (SD-3212 PR A0)

Generated: 2026-12-17T14:00:59.335Z
Source: packed and installed `tests/consumer-typecheck/node_modules/superdoc`

## Counts

| Source | Path | Count |
|---|---|---|
| types.import | `./dist/superdoc/src/public/index.d.ts` | 356 |
| types.require | `./dist/superdoc/src/public/index.d.cts` | 356 |
| import | `./dist/superdoc.es.js` | 15 |
| require | `./dist/superdoc.cjs` | 15 |
| **union** |  | **356** |

## Divergences

- types.import only (not in types.require): 0
- types.require only (not in types.import): 0
- ESM only (not in CJS): 0
- CJS only (not in ESM): 0
- typed but no runtime export (phantom risk): 341
- runtime export but not typed (silent shadow on root): 0

### Type-only names (no runtime)

- `AwarenessState`
- `AwarenessUser`
- `BlockChange`
- `BlockNavigationAddress`
- `BlocksListResult`
- `BookmarkAddress`
- `BookmarkInfo`
- `BorrowedSuperDocUI`
- `BuiltInCommandId`
- `BuiltInKeyboardShortcut`
- `BuiltInKeyboardShortcutBindingId`
- `BuiltInKeyboardShortcutCommandId`
- `CanPerformPermissionParams`
- `ChangeAction`
- `ChangeActionData`
- `ChangeActionScope`
- `ChangeActor`
- `ChangeCause`
- `ChangeProvenance`
- `ChangeRecord`
- `ChangesConfig`
- `CollaborationConfig`
- `CommentAction`
- `CommentActionResult`
- `CommentActionSelection`
- `CommentAddress`
- `CommentInteractionConfig`
- `CommentInteractionLevel`
- `CommentsConfig`
- `CommentsLayout`
- `CommentsLayoutState`
- `CommentsResponsiveConfig`
- `CommentsType`
- `Config`
- `ContentControlActiveChangePayload`
- `ContentControlBlockBoxOptions`
- `ContentControlClickPayload`
- `ContentControlInlineBoxOptions`
- `ContentControlPresentation`
- `ContentControlRef`
- `ContentControlsConfig`
- `ContentControlsInteractionConfig`
- `ContextMenuConfig`
- `ContextMenuContext`
- `ContextMenuItem`
- `ContextMenuOpenContext`
- `ContextMenuResolvedItem`
- `ContextMenuResolvedSection`
- `ContextMenuSection`
- `ContextMenuSelectContext`
- `ContextMenuSelectPayload`
- `ContextMenuSelectReadiness`
- `DiagnosticsConfig`
- `DiffApplyEligibility`
- `DiffApplyEligibilityBlocker`
- `DiffApplyEligibilityBlockerCode`
- `DiffApplyModeEligibility`
- `DiffApplyOperationReceipt`
- `DiffApplyResult`
- `DiffApplyReviewItem`
- `DiffPayload`
- `DirectSurfaceRequest`
- `DocRange`
- `Document`
- `DocumentApi`
- `DocumentCollaborationConfig`
- `DocumentDataSource`
- `DocumentLoadOptions`
- `DocumentMode`
- `DocumentProtectionState`
- `DocumentReplacementResult`
- `DocumentSource`
- `DocumentUploadSource`
- `EditorRendering`
- `EditorSurface`
- `EditorTransactionEvent`
- `EditorUpdateEvent`
- `EffectiveCommentsLayout`
- `EntityAddress`
- `ExportParams`
- `ExportType`
- `ExternalPopoverRenderContext`
- `ExternalSurfaceRenderContext`
- `FindReplaceConfig`
- `FindReplaceContext`
- `FindReplaceHandle`
- `FindReplaceRenderContext`
- `FindReplaceResolution`
- `FlowBlock`
- `FlowMode`
- `FontFamilyOption`
- `FontResolutionRecord`
- `FontsChangedPayload`
- `FontsChangedSource`
- `FontsConfig`
- `FontsResolvedPayload`
- `HyperlinkActivationContext`
- `HyperlinkActivationHandler`
- `HyperlinkActivationResult`
- `HyperlinkRenderContext`
- `HyperlinkTarget`
- `HyperlinksConfig`
- `IconId`
- `IntentSurfaceRequest`
- `InteractionConfig`
- `InteractionHistoryConfig`
- `InteractionHistoryEvent`
- `InteractionHistorySnapshot`
- `KeyboardShortcutsConfig`
- `KnownThemeToken`
- `Layout`
- `LayoutEngineOptions`
- `LayoutFragment`
- `LayoutMetrics`
- `LayoutMode`
- `LayoutPage`
- `LinkPopoverConfig`
- `LinkPopoverContext`
- `LinkPopoverResolution`
- `LinkPopoverResolver`
- `Modules`
- `NavigableAddress`
- `PageBodyTarget`
- `PageMetricsHandle`
- `PageMetricsPage`
- `PageMetricsSnapshot`
- `PasswordPromptAttemptResult`
- `PasswordPromptConfig`
- `PasswordPromptContext`
- `PasswordPromptHandle`
- `PasswordPromptRenderContext`
- `PasswordPromptResolution`
- `PermissionRangeEditor`
- `PermissionRangeEditorResolution`
- `PermissionResolver`
- `PermissionResolverParams`
- `ProofingCapabilities`
- `ProofingCheckRequest`
- `ProofingCheckResult`
- `ProofingConfig`
- `ProofingError`
- `ProofingIssue`
- `ProofingIssueKind`
- `ProofingProvider`
- `ProofingSegment`
- `ProofingSegmentMetadata`
- `ProofingStatus`
- `ProofingSuggestRequest`
- `ProofingSuggestResult`
- `RenderHealthSnapshot`
- `RenderHealthStatus`
- `ResolveRangeOutput`
- `ResolvedFindReplaceTexts`
- `ResolvedPasswordPromptTexts`
- `RulerConfig`
- `SdtRef`
- `SearchConfig`
- `SearchFloatingConfig`
- `SearchMatch`
- `SearchStrings`
- `SelectionHandle`
- `SelectionInfo`
- `SetEditingRestrictionInput`
- `StoryLocator`
- `StructuredDocumentSource`
- `SuperDocActiveEditorExtensions`
- `SuperDocActiveEditorExtensionsCommands`
- `SuperDocActiveEditorExtensionsDiagnostics`
- `SuperDocAnchor`
- `SuperDocAnchorApi`
- `SuperDocAnchorCollection`
- `SuperDocAnchorStatus`
- `SuperDocAnchorTarget`
- `SuperDocAwarenessUpdatePayload`
- `SuperDocCharRange`
- `SuperDocCollaborationConnectionChangePayload`
- `SuperDocCollaborationConnectionKind`
- `SuperDocCollaborationConnectionState`
- `SuperDocCollaborationRecovery`
- `SuperDocCollaborationScope`
- `SuperDocCollaborationSessionChangePayload`
- `SuperDocCollaborationSessionState`
- `SuperDocCollaborationUpgradeError`
- `SuperDocCommandApi`
- `SuperDocCommandExecuteContext`
- `SuperDocCommandState`
- `SuperDocCommandStateContext`
- `SuperDocCommentsListChangePayload`
- `SuperDocCommentsUpdatePayload`
- `SuperDocContentErrorPayload`
- `SuperDocDecoration`
- `SuperDocDecorationApi`
- `SuperDocDecorationContext`
- `SuperDocDecorationData`
- `SuperDocDecorationProvider`
- `SuperDocDiagnosticCode`
- `SuperDocDiagnosticStage`
- `SuperDocDiagnostics`
- `SuperDocDisposableBag`
- `SuperDocDocumentModeChangePayload`
- `SuperDocEditorPayload`
- `SuperDocExceptionCollaborationPayload`
- `SuperDocExceptionDiagnosticPayload`
- `SuperDocExceptionEditorPayload`
- `SuperDocExceptionHyperlinkPayload`
- `SuperDocExceptionPayload`
- `SuperDocExceptionRestorePayload`
- `SuperDocExceptionStorePayload`
- `SuperDocExceptionToolbarPayload`
- `SuperDocExtension`
- `SuperDocExtensionActivateReturn`
- `SuperDocExtensionCapabilities`
- `SuperDocExtensionCommandHandle`
- `SuperDocExtensionCommandListEntry`
- `SuperDocExtensionCommandRegistration`
- `SuperDocExtensionCommandStateView`
- `SuperDocExtensionContext`
- `SuperDocExtensionDiagnostic`
- `SuperDocExtensionDiagnostics`
- `SuperDocExtensionDisposable`
- `SuperDocExtensionEventApi`
- `SuperDocExtensionPhase`
- `SuperDocExtensionSnapshot`
- `SuperDocExtensionStorage`
- `SuperDocFitWidthOptions`
- `SuperDocFontFace`
- `SuperDocFontFamily`
- `SuperDocFontsApi`
- `SuperDocFormattingMarksChangePayload`
- `SuperDocGuardedDoc`
- `SuperDocGuardedDocQuery`
- `SuperDocGuardedDocSelection`
- `SuperDocInlineBoxAppearance`
- `SuperDocInlineBoxLayout`
- `SuperDocInlineBoxOptions`
- `SuperDocLayoutEngineOptions`
- `SuperDocLockedPayload`
- `SuperDocMeasurementUnit`
- `SuperDocMeasurementUnitChangePayload`
- `SuperDocMutationAffect`
- `SuperDocMutationEvent`
- `SuperDocMutationFilter`
- `SuperDocMutationOrigin`
- `SuperDocPageCountKnownPayload`
- `SuperDocPageMarginsChangePayload`
- `SuperDocPaginationUpdatePayload`
- `SuperDocPaintEvent`
- `SuperDocReadyPayload`
- `SuperDocReceiptSuccess`
- `SuperDocSaveEvent`
- `SuperDocSelectionEvent`
- `SuperDocSelectionPoint`
- `SuperDocSelectionTarget`
- `SuperDocState`
- `SuperDocStoryLocator`
- `SuperDocTelemetryConfig`
- `SuperDocTextAddress`
- `SuperDocTextTarget`
- `SuperDocTranslations`
- `SuperDocUI`
- `SuperDocViewportChangePayload`
- `SuperDocViewportMetrics`
- `SuperDocVisibleRange`
- `SuperDocVisualApi`
- `SuperDocVisualHandle`
- `SuperDocVisualOptions`
- `SuperDocVisualTarget`
- `SuperDocWorkerFailureDetail`
- `SuperDocZoomConfig`
- `SuperDocZoomMode`
- `SuperDocZoomPayload`
- `SuperDocZoomState`
- `SurfaceComponentProps`
- `SurfaceFloatingPlacement`
- `SurfaceHandle`
- `SurfaceMode`
- `SurfaceOutcome`
- `SurfaceRequest`
- `SurfaceResolution`
- `SurfaceResolver`
- `SurfacesConfig`
- `SurfacesModuleConfig`
- `TextAddress`
- `TextSegment`
- `TextTarget`
- `ThemeAppearance`
- `ThemeBuildOptions`
- `ThemeColors`
- `ThemeConfig`
- `ThemeResult`
- `ThemeScopeConfig`
- `ThemeVariableOverrides`
- `ToolbarCommandId`
- `ToolbarConfig`
- `ToolbarCustomButton`
- `ToolbarCustomButtonCommand`
- `ToolbarCustomButtonCommandId`
- `ToolbarCustomButtonConfig`
- `ToolbarCustomButtonContext`
- `ToolbarCustomButtonItem`
- `ToolbarCustomDropdownCommandId`
- `ToolbarCustomDropdownConfig`
- `ToolbarCustomDropdownItem`
- `ToolbarCustomDropdownOption`
- `ToolbarCustomItem`
- `ToolbarCustomItemSelectContext`
- `ToolbarCustomItemSelectHandler`
- `ToolbarCustomOption`
- `ToolbarCustomSeparatorConfig`
- `ToolbarCustomSeparatorItem`
- `ToolbarDropdownOption`
- `ToolbarFontOption`
- `ToolbarIconId`
- `ToolbarItemId`
- `ToolbarOptionalItemId`
- `ToolbarRegion`
- `ToolbarStringId`
- `TouchInteractionConfig`
- `TrackChangeAuthor`
- `TrackChangeHighlightColors`
- `TrackChangesAuthorColorsConfig`
- `TrackChangesConfig`
- `TrackChangesInteractionConfig`
- `TrackChangesModuleConfig`
- `TrackChangesReplacementMode`
- `TrackChangesSemanticColorsConfig`
- `TrackedChangeAddress`
- `TrackedChangeSemanticColorKey`
- `TrackedChangeSemanticColorResolverInput`
- `UIConfig`
- `UpgradeToCollaborationOptions`
- `UpgradeToCollaborationResult`
- `User`
- `UserClaim`
- `UserClaimContext`
- `V2CollaborationConfig`
- `ViewOptions`
- `ViewingOptions`
- `ViewingTrackedChangesMode`
- `ViewingVisibilityConfig`
- `WritingAssistanceConfig`

## Evidence table

| Name | dts | dcts | esm | cjs | fixtures | jsdoc | docs | examples | demos |
|---|---|---|---|---|---|---|---|---|---|
| `AwarenessState` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `AwarenessUser` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `BlankDOCX` | ✓ | ✓ | ✓ | ✓ | 1 |   | 1 | 2 | 3 |
| `BlockChange` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `BlockNavigationAddress` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `BlocksListResult` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `BookmarkAddress` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `BookmarkInfo` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `BorrowedSuperDocUI` | ✓ | ✓ |   |   | 3 |   | 1 | 0 | 0 |
| `BuiltInCommandId` | ✓ | ✓ |   |   | 2 |   | 1 | 0 | 0 |
| `BuiltInKeyboardShortcut` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `BuiltInKeyboardShortcutBindingId` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `BuiltInKeyboardShortcutCommandId` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `CanPerformPermissionParams` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ChangeAction` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ChangeActionData` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ChangeActionScope` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ChangeActor` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ChangeCause` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ChangeProvenance` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ChangeRecord` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ChangesConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `CollaborationConfig` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `CommentAction` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `CommentActionResult` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `CommentActionSelection` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `CommentAddress` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `CommentInteractionConfig` | ✓ | ✓ |   |   | 3 |   | 0 | 0 | 0 |
| `CommentInteractionLevel` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `CommentsConfig` | ✓ | ✓ |   |   | 2 |   | 2 | 0 | 0 |
| `CommentsLayout` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `CommentsLayoutState` | ✓ | ✓ |   |   | 0 |   | 0 | 0 | 0 |
| `CommentsResponsiveConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `CommentsType` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `Config` | ✓ | ✓ |   |   | 56 |   | 21 | 2 | 0 |
| `ContentControlActiveChangePayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ContentControlBlockBoxOptions` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ContentControlClickPayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ContentControlInlineBoxOptions` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ContentControlPresentation` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ContentControlRef` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ContentControlsConfig` | ✓ | ✓ |   |   | 3 |   | 0 | 0 | 0 |
| `ContentControlsInteractionConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ContextMenuConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ContextMenuContext` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ContextMenuItem` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ContextMenuOpenContext` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ContextMenuResolvedItem` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ContextMenuResolvedSection` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ContextMenuSection` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ContextMenuSelectContext` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ContextMenuSelectPayload` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `ContextMenuSelectReadiness` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `DOCX` | ✓ | ✓ | ✓ | ✓ | 1 |   | 536 | 60 | 2 |
| `DiagnosticsConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `DiffApplyEligibility` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `DiffApplyEligibilityBlocker` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `DiffApplyEligibilityBlockerCode` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `DiffApplyModeEligibility` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `DiffApplyOperationReceipt` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `DiffApplyResult` | ✓ | ✓ |   |   | 3 |   | 0 | 0 | 0 |
| `DiffApplyReviewItem` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `DiffPayload` | ✓ | ✓ |   |   | 3 |   | 0 | 0 | 0 |
| `DirectSurfaceRequest` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `DocRange` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `Document` | ✓ | ✓ |   |   | 3 |   | 204 | 43 | 6 |
| `DocumentApi` | ✓ | ✓ |   |   | 11 |   | 2 | 0 | 0 |
| `DocumentCollaborationConfig` | ✓ | ✓ |   |   | 6 |   | 14 | 0 | 0 |
| `DocumentDataSource` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `DocumentLoadError` | ✓ | ✓ | ✓ | ✓ | 1 |   | 3 | 0 | 0 |
| `DocumentLoadOptions` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `DocumentMode` | ✓ | ✓ |   |   | 4 |   | 1 | 2 | 0 |
| `DocumentProtectionState` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `DocumentReplacementResult` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `DocumentSource` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `DocumentUploadSource` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `EditorRendering` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `EditorSurface` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `EditorTransactionEvent` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `EditorUpdateEvent` | ✓ | ✓ |   |   | 2 |   | 1 | 0 | 0 |
| `EffectiveCommentsLayout` | ✓ | ✓ |   |   | 0 |   | 0 | 0 | 0 |
| `EntityAddress` | ✓ | ✓ |   |   | 1 |   | 1 | 0 | 0 |
| `ExportParams` | ✓ | ✓ |   |   | 7 |   | 0 | 0 | 0 |
| `ExportType` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ExternalPopoverRenderContext` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `ExternalSurfaceRenderContext` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `FindReplaceConfig` | ✓ | ✓ |   |   | 3 |   | 0 | 0 | 0 |
| `FindReplaceContext` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `FindReplaceHandle` | ✓ | ✓ |   |   | 2 |   | 1 | 0 | 0 |
| `FindReplaceRenderContext` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `FindReplaceResolution` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `FlowBlock` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `FlowMode` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `FontFamilyOption` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `FontResolutionRecord` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `FontsChangedPayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `FontsChangedSource` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `FontsConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `FontsResolvedPayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `HTML` | ✓ | ✓ | ✓ | ✓ | 1 |   | 71 | 0 | 0 |
| `HyperlinkActivationContext` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `HyperlinkActivationHandler` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `HyperlinkActivationResult` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `HyperlinkRenderContext` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `HyperlinkTarget` | ✓ | ✓ |   |   | 2 |   | 1 | 0 | 0 |
| `HyperlinksConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `IconId` | ✓ | ✓ |   |   | 2 |   | 1 | 0 | 0 |
| `IntentSurfaceRequest` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `InteractionConfig` | ✓ | ✓ |   |   | 3 |   | 0 | 0 | 0 |
| `InteractionHistoryConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `InteractionHistoryEvent` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `InteractionHistorySnapshot` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `KeyboardShortcutsConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `KnownThemeToken` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `Layout` | ✓ | ✓ |   |   | 2 |   | 9 | 0 | 0 |
| `LayoutEngineOptions` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `LayoutFragment` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `LayoutMetrics` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `LayoutMode` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `LayoutPage` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `LinkPopoverConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `LinkPopoverContext` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `LinkPopoverResolution` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `LinkPopoverResolver` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `Modules` | ✓ | ✓ |   |   | 3 |   | 0 | 0 | 0 |
| `NavigableAddress` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `PDF` | ✓ | ✓ | ✓ | ✓ | 1 |   | 4 | 0 | 0 |
| `PageBodyTarget` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `PageMetricsHandle` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `PageMetricsPage` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `PageMetricsSnapshot` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `PasswordPromptAttemptResult` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `PasswordPromptConfig` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `PasswordPromptContext` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `PasswordPromptHandle` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `PasswordPromptRenderContext` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `PasswordPromptResolution` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `PermissionRangeEditor` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `PermissionRangeEditorResolution` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `PermissionResolver` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `PermissionResolverParams` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ProofingCapabilities` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ProofingCheckRequest` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ProofingCheckResult` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ProofingConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ProofingError` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ProofingIssue` | ✓ | ✓ |   |   | 2 |   | 0 | 2 | 0 |
| `ProofingIssueKind` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ProofingProvider` | ✓ | ✓ |   |   | 2 |   | 0 | 3 | 0 |
| `ProofingSegment` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ProofingSegmentMetadata` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ProofingStatus` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ProofingSuggestRequest` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ProofingSuggestResult` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `RenderHealthSnapshot` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `RenderHealthStatus` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ResolveRangeOutput` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `ResolvedFindReplaceTexts` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `ResolvedPasswordPromptTexts` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `RulerConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SdtRef` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SearchConfig` | ✓ | ✓ |   |   | 3 |   | 0 | 0 | 0 |
| `SearchFloatingConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SearchMatch` | ✓ | ✓ |   |   | 3 |   | 0 | 0 | 0 |
| `SearchStrings` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SelectionHandle` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SelectionInfo` | ✓ | ✓ |   |   | 2 |   | 1 | 0 | 0 |
| `SetEditingRestrictionInput` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `StoryLocator` | ✓ | ✓ |   |   | 1 |   | 4 | 0 | 0 |
| `StructuredDocumentSource` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDoc` | ✓ | ✓ | ✓ | ✓ | 58 |   | 672 | 76 | 6 |
| `SuperDocActiveEditorExtensions` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocActiveEditorExtensionsCommands` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocActiveEditorExtensionsDiagnostics` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocAnchor` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocAnchorApi` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocAnchorCollection` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocAnchorStatus` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocAnchorTarget` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocAwarenessUpdatePayload` | ✓ | ✓ |   |   | 1 |   | 0 | 2 | 0 |
| `SuperDocCharRange` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocCollaborationConnectionChangePayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocCollaborationConnectionKind` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocCollaborationConnectionState` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocCollaborationRecovery` | ✓ | ✓ |   |   | 0 |   | 0 | 0 | 0 |
| `SuperDocCollaborationScope` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocCollaborationSessionChangePayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocCollaborationSessionState` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocCollaborationUpgradeError` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocCommandApi` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocCommandExecuteContext` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocCommandState` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocCommandStateContext` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocCommentsListChangePayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocCommentsUpdatePayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocContentErrorPayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocDecoration` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocDecorationApi` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocDecorationContext` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocDecorationData` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocDecorationProvider` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocDiagnosticCode` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocDiagnosticStage` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocDiagnostics` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocDisposableBag` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocDocumentModeChangePayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocEditorPayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocExceptionCollaborationPayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocExceptionDiagnosticPayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocExceptionEditorPayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocExceptionHyperlinkPayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocExceptionPayload` | ✓ | ✓ |   |   | 3 |   | 0 | 0 | 0 |
| `SuperDocExceptionRestorePayload` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocExceptionStorePayload` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocExceptionToolbarPayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocExtension` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocExtensionActivateReturn` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocExtensionCapabilities` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocExtensionCommandHandle` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocExtensionCommandListEntry` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocExtensionCommandRegistration` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocExtensionCommandStateView` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocExtensionContext` | ✓ | ✓ |   |   | 3 |   | 0 | 0 | 0 |
| `SuperDocExtensionDiagnostic` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocExtensionDiagnostics` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocExtensionDisposable` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocExtensionEventApi` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocExtensionPhase` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocExtensionSnapshot` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocExtensionStorage` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocFitWidthOptions` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocFontFace` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocFontFamily` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocFontsApi` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocFormattingMarksChangePayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocGuardedDoc` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocGuardedDocQuery` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocGuardedDocSelection` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocInlineBoxAppearance` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocInlineBoxLayout` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocInlineBoxOptions` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocLayoutEngineOptions` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocLockedPayload` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocMeasurementUnit` | ✓ | ✓ |   |   | 3 |   | 0 | 0 | 0 |
| `SuperDocMeasurementUnitChangePayload` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocMutationAffect` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocMutationEvent` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocMutationFilter` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocMutationOrigin` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocPageCountKnownPayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocPageMarginsChangePayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocPaginationUpdatePayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocPaintEvent` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocReadyPayload` | ✓ | ✓ |   |   | 3 |   | 0 | 0 | 0 |
| `SuperDocReceiptSuccess` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocSaveEvent` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocSelectionEvent` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocSelectionPoint` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocSelectionTarget` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocState` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocStoryLocator` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocTelemetryConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocTextAddress` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocTextTarget` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocTranslations` | ✓ | ✓ |   |   | 3 |   | 10 | 2 | 0 |
| `SuperDocUI` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocViewportChangePayload` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocViewportMetrics` | ✓ | ✓ |   |   | 3 |   | 0 | 0 | 0 |
| `SuperDocVisibleRange` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocVisualApi` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocVisualHandle` | ✓ | ✓ |   |   | 4 |   | 1 | 0 | 0 |
| `SuperDocVisualOptions` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocVisualTarget` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocWorkerFailureDetail` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocZoomConfig` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocZoomMode` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SuperDocZoomPayload` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SuperDocZoomState` | ✓ | ✓ |   |   | 3 |   | 1 | 0 | 0 |
| `SurfaceComponentProps` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SurfaceFloatingPlacement` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SurfaceHandle` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SurfaceMode` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SurfaceOutcome` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SurfaceRequest` | ✓ | ✓ |   |   | 3 |   | 0 | 0 | 0 |
| `SurfaceResolution` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SurfaceResolver` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `SurfacesConfig` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `SurfacesModuleConfig` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `TextAddress` | ✓ | ✓ |   |   | 2 |   | 9 | 0 | 0 |
| `TextSegment` | ✓ | ✓ |   |   | 1 |   | 1 | 0 | 0 |
| `TextTarget` | ✓ | ✓ |   |   | 1 |   | 12 | 0 | 0 |
| `ThemeAppearance` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ThemeBuildOptions` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ThemeColors` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ThemeConfig` | ✓ | ✓ |   |   | 2 |   | 2 | 0 | 0 |
| `ThemeResult` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ThemeScopeConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ThemeVariableOverrides` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ToolbarCommandId` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ToolbarConfig` | ✓ | ✓ |   |   | 4 |   | 1 | 0 | 0 |
| `ToolbarCustomButton` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ToolbarCustomButtonCommand` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ToolbarCustomButtonCommandId` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ToolbarCustomButtonConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ToolbarCustomButtonContext` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `ToolbarCustomButtonItem` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `ToolbarCustomDropdownCommandId` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ToolbarCustomDropdownConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ToolbarCustomDropdownItem` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `ToolbarCustomDropdownOption` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `ToolbarCustomItem` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ToolbarCustomItemSelectContext` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ToolbarCustomItemSelectHandler` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `ToolbarCustomOption` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ToolbarCustomSeparatorConfig` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `ToolbarCustomSeparatorItem` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `ToolbarDropdownOption` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ToolbarFontOption` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ToolbarIconId` | ✓ | ✓ |   |   | 3 |   | 0 | 0 | 0 |
| `ToolbarItemId` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ToolbarOptionalItemId` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `ToolbarRegion` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ToolbarStringId` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `TouchInteractionConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `TrackChangeAuthor` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `TrackChangeHighlightColors` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `TrackChangesAuthorColorsConfig` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `TrackChangesConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `TrackChangesInteractionConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `TrackChangesModuleConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `TrackChangesReplacementMode` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `TrackChangesSemanticColorsConfig` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `TrackedChangeAddress` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `TrackedChangeSemanticColorKey` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `TrackedChangeSemanticColorResolverInput` | ✓ | ✓ |   |   | 1 |   | 0 | 0 | 0 |
| `UIConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `UpgradeToCollaborationOptions` | ✓ | ✓ |   |   | 3 |   | 0 | 0 | 0 |
| `UpgradeToCollaborationResult` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `User` | ✓ | ✓ |   |   | 3 |   | 2 | 0 | 0 |
| `UserClaim` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `UserClaimContext` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `V2CollaborationConfig` | ✓ | ✓ |   |   | 3 |   | 1 | 0 | 0 |
| `ViewOptions` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ViewingOptions` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ViewingTrackedChangesMode` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `ViewingVisibilityConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `WritingAssistanceConfig` | ✓ | ✓ |   |   | 2 |   | 0 | 0 | 0 |
| `buildTheme` | ✓ | ✓ | ✓ | ✓ | 2 |   | 11 | 0 | 0 |
| `compareVersions` | ✓ | ✓ | ✓ | ✓ | 1 |   | 1 | 0 | 0 |
| `createTheme` | ✓ | ✓ | ✓ | ✓ | 2 |   | 30 | 0 | 0 |
| `defineSuperDocExtension` | ✓ | ✓ | ✓ | ✓ | 1 |   | 5 | 0 | 0 |
| `getBuiltInKeyboardShortcuts` | ✓ | ✓ | ✓ | ✓ | 1 |   | 4 | 0 | 0 |
| `getFileObject` | ✓ | ✓ | ✓ | ✓ | 1 |   | 1 | 0 | 0 |
| `getSuperDocMessage` | ✓ | ✓ | ✓ | ✓ | 1 |   | 3 | 0 | 0 |
| `listPermissionRangeEditors` | ✓ | ✓ | ✓ | ✓ | 1 |   | 3 | 0 | 0 |
| `resolvePermissionRangeEditor` | ✓ | ✓ | ✓ | ✓ | 1 |   | 3 | 0 | 0 |
