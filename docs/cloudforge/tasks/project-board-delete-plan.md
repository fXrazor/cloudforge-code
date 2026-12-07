# Plan: Project Board — Delete, Board View & Layout (V1)

Spec: [SPEC-project-board-delete.md](../spec/SPEC-project-board-delete.md) (approved, deletion authority = A).

## Shape of the work

Two repos, sequenced. Backend first (the desktop depends on the new method), then desktop. Capabilities 2–3 (board view + layout) are desktop-only and can proceed in parallel with the backend method once the protocol is agreed.

```
Backend:  protocol doc → Rust delete_architecture → fixtures/tests
Desktop:  client.deleteArchitecture → controller.deleteArchitecture → command + tree menu
          → gallery message/action → board-view health → layout CSS → tests
```

## Backend (CloudForge-Backend, Z:\CloudForge-Backend)

1. **Protocol doc** — add a `deleteArchitecture { workspaceId, architectureId }` row to `docs/protocol/cloudforge-service-v1.md`, modeled on `renameArchitecture`: returns the project result + `deletedArchitectureId`; removes `architectures/<name>/` for a local architecture (staged remove, create-new inverse) or the linked entry for a linked one; faults `SCOPE_DENIED` (unknown), `INVALID_STATE` (no project), `WORKSPACE_UNAVAILABLE`. Note it does not touch other architectures' files or recovery history.
2. **Rust method** — `delete_architecture` in `service/src/workspace/project.rs`, mirroring `rename_architecture`'s grant lookup + local/linked split; local path removes the architecture directory via the guarded store; linked path removes the `linkedArchitectures[]` marker entry and rewrites the marker. Update the in-grant `architectures` list.
3. **Tests/fixtures** — Rust unit/integration test for local + linked delete, unknown id, and that siblings are untouched; protocol fixture if the suite uses them.

## Desktop (CloudForge-Code, this repo)

4. **Client** — `client.deleteArchitecture(workspaceId, architectureId)` in `src/templates`-style strict client (project service), parsing `{ deletedArchitectureId }`.
5. **Controller** — `controller.deleteArchitecture(architectureId)`: confirmation naming the architecture, call service, on success refresh project + clear active/architecture state if it was open, show truthful message; on failure show error and leave board unchanged.
6. **Command + tree menu** — register `cloudforge.deleteArchitecture` and add it to the architecture row context menu in `projectsView.ts` (contextValue-gated, not for unavailable rows).
7. **Gallery** — add a `delete` message + per-card action in `galleryPanel.ts`/`galleryHtml.ts`, reusing the controller confirmation.
8. **Board-view health** — surface existing diagnostics (error/warning marker, provider, last-read) as card/row description without new persistent chrome.
9. **Layout CSS** — fix tree row overflow / card clipping at narrow widths and many architectures.
10. **Tests** — node tests for the client parser, controller logic (injected service call), gallery message parse; tsc + both suites.

## Risks

- **Cross-repo protocol drift** — land the protocol doc + Rust method first; desktop merges only after the method exists in a paired binary.
- **Destructive op** — confirmation is mandatory; failure path must leave the board unchanged (test it).
- **Linked vs local** — linked architectures must not delete repo files; only the marker entry.

## Verification checkpoints

- Backend: `cargo test --locked`, `cargo clippy`, `cargo fmt --check`, protocol fixtures.
- Desktop: `tsc` (ext + studio), `node --test` (ext + studio), esbuild bundle.
- Manual: delete a local architecture in the Workbench; confirm files gone, board refreshed; delete failure leaves board intact.