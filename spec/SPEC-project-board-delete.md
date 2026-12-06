# Spec: Project Board — Delete, Board View & Layout — V1

Status: approved (deletion authority = option A: new Rust service method + protocol bump)

## Objective

Make the CloudForge project board (the `cloudforge.projects` tree + the architecture gallery/board webview) a first-class place to manage the lifecycle of projects and their architectures, and fix layout problems that make the board hard to read.

Three capabilities, in dependency order:

1. **Delete architectures (and, where authorized, projects) with all related resources** — a user can remove an architecture from the board and have its Terraform files, generated code, and Studio presentation state removed together, with a clear confirmation and a truthful result.
2. **Board-view improvements** — the gallery/board shows each architecture's real state (errors/warnings, provider, last-read, pending) with actionable controls, canvas-first (no persistent chrome that doesn't support the task).
3. **Layout fixes** — the board tree and gallery cards lay out cleanly at narrow widths and with many architectures (no overflow, no clipped text, stable alignment).

Success looks like: a user can delete an architecture they no longer want without hunting through the filesystem, the board communicates what each architecture is and whether it's healthy, and the layout holds up with a realistic number of architectures.

## Tech Stack

- TypeScript, VS Code extension host (`extensions/cloudforge`), webview (gallery HTML/JS), Studio (React) for canvas.
- Rust service (CloudForge-Backend) owns all filesystem mutation via the canonical protocol v1.

## Commands

```
Type check (ext):   npx tsc -p extensions/cloudforge/tsconfig.json --noEmit
Type check (studio): npx tsc --noEmit   (in extensions/cloudforge/studio)
Test (ext):         CLOUDFORGE_REPO=Z:\CloudForge-Backend node --test extensions/cloudforge/test/*.test.ts
Test (studio):      node --test src/*.test.ts   (in extensions/cloudforge/studio)
Bundle:             node extensions/cloudforge/esbuild.mts
```

## Project Structure

```
extensions/cloudforge/src/project/   → board tree (projectsView.ts), gallery webview (galleryPanel.ts, gallery.ts, galleryHtml.ts), controller.ts (project actions), model.ts (types)
extensions/cloudforge/src/extension.ts → command registration
extensions/cloudforge/test/          → node --test suites
extensions/cloudforge/studio/src/    → Studio canvas (presentation state only)
```

## Code Style

Pure, node-testable modules with strict response parsing (mirror `templates/model.ts`); the extension reads no files itself — the Rust service is the authority. Example:

```ts
// strict parse, drop anything that doesn't match the documented shape
export function parseDeleteResult(value: unknown): DeleteResult | undefined {
    if (!isRecord(value) || typeof value.deleted !== 'boolean') { return undefined; }
    return { deleted: value.deleted, ... };
}
```

## Testing Strategy

`node --test` for all pure modules (parsers, store/controller logic with an injected service call). New parser and controller logic ships with focused TDD tests. No live-host requirement for the core; UI wiring verified by build + a manual Workbench check.

## Boundaries

- **Always:** route every filesystem mutation through the Rust service; parse every response strictly; confirm before deleting; run tsc + node tests before commit.
- **Ask first:** any new backend protocol method (cross-repo, needs CloudForge-Backend + protocol change); deleting a whole project vs. one architecture; whether deletion is undoable.
- **Never:** delete files from the extension directly; guess Rust cache/store paths; remove a failing test to get green.

## Success Criteria

- A user can delete an architecture from the board; on success its folder/files and Studio state are gone, the board refreshes, and a truthful message is shown; on failure the board is unchanged and the error is shown.
- Deletion is gated by a confirmation that names exactly what is removed.
- The board (tree + gallery) shows per-architecture health and provider without overflow or clipped text at narrow widths and with many architectures.
- All new logic has node tests; tsc + both suites green.

## CRITICAL BLOCKER — deletion authority (needs a decision before code)

The canonical protocol v1 has **no** `deleteArchitecture` / `deleteProject` / `removeWorkspace` method. `forgetProjectAccess` only removes the consent record; it does **not** delete files. So capability 1 cannot be implemented truthfully without one of:

- **(A) New Rust service method** (e.g. `deleteArchitecture { workspaceId, architectureId }`) in CloudForge-Backend + a protocol bump — the clean, safe path, but cross-repo and needs the backend owner + approvals.
- **(B) Desktop-side guarded delete** — the extension deletes files itself, which violates the "service owns the filesystem" boundary and is **not** recommended.
- **(C) Defer capability 1** — ship board-view + layout fixes (capabilities 2–3) now, and queue deletion behind the backend method.

Recommendation: **(A)** if the backend owner is available, else **(C)** for this cycle. Do not implement (B).

## Out of Scope (Deferred)

- Deleting a whole project (needs its own authority + confirmation model) — deferred until single-architecture deletion ships.
- Undo/restore of a deleted architecture (Stage 16 restore covers file history, not deletion) — deferred.
- Drag-reorder of architectures on the board — deferred.

## Open Questions

1. **Resolved:** deletion authority = **(A)** new Rust service method (`deleteArchitecture`) in CloudForge-Backend + protocol bump; desktop routes through it and parses strictly.
2. Deleting an architecture removes its recovery-history snapshots (the architecture folder is removed as a unit); Stage 16 restore history for other architectures is untouched.
3. "Board view" = both the gallery webview and the `cloudforge.projects` tree.