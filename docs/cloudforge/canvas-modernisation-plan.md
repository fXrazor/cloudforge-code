# Canvas modernisation and live Terraform

## Architecture and reference review

- The supplied CloudLab Forge 3.0 desktop uses React Flow in apps/desktop/src/Canvas.tsx over its typed graph model and has a separate Rust/Tauri host. The screenshot is from the shipped Code OSS product. Its Studio webview renders DesignCanvas and ResourceWorkspace over one Architecture/history reducer. serviceAdapter projects Rust snapshots into that model and the extension brokers source writes and refreshes. Keep implementation in CloudForge Code and the canonical Rust service where required.
- The Brainboard feature matrix and initial canvas ADR distinguish visual grouping, infrastructure inheritance and provider schemas. Preserve those distinct operations and the existing Terraform data model.
- AFFiNE BlockSuite separates pointer tools, editor keyboard handling, note creation and focus, and contextual toolbar controls. Reuse the interaction patterns with CloudForge's existing components and visual identity. Keep pointer gestures and text selection separate and restore focus when contextual controls close.

## Implementation phases

1. Repair Problems reporting. Validate draft addresses by declaration identity. Resolve navigable diagnostics against the active architecture and actual source files, retain source-less findings in Studio, and clear obsolete markers after a switch, rename or deletion. Verify a multi-file template in packaged Windows, including clicking a real diagnostic and handling an unsaved draft.
2. Follow the existing live-sync plan in HANDOFF. Finish the guarded edit and recovery path before replacing the Auto/Restricted selector. Configuration and Terraform editors should update the same draft as input becomes valid. Keep incomplete edits visible and offer an explicit Save/Review action when needed. Preserve conflicting external and native editor edits. No editing action should run an infrastructure deployment. Verify source bytes, revisions, undo, and project isolation.
3. Improve pan, zoom, selection, snapping and connectors. Keep gesture previews outside semantic undo and commit once per completed action. Measure pointer movement and release separately on the small and 2,016-resource fixtures.
4. Refine the property panel and drawing editor. Use contextual inspector groups, original design tokens and keyboard-accessible controls. When editing note or shape text, Enter inserts a newline, Escape exits editing and restores canvas focus, and canvas shortcuts do not consume text editing keys. Verify multiline editing, formatting, resizing, and edit persistence after reopen.
5. Audit shared visual states and accessibility. Check reduced motion, contrast, keyboard traversal, and narrow inspector widths. Verify legacy project round trips and repeat performance measurements.

Further research should map AFFiNE viewport, drag and inspector implementations to the existing Studio gesture paths before changing them. This is an initial plan, not a complete reference or packaged-app audit.
