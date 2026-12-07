# Handoff: remove/delete templates and an easy-to-find package folder

> **Reconciled 4 December 2026 (Q19).** The online-removal gap described here is now closed in desktop `main`: the Remove command routes downloaded packages to `removeOnlineTemplatePackage` (commit `1560d0bff93`), and `listOnlineTemplatePackages` / `downloadOnlineTemplatePackage` are wired in the client/store (`14ddbd5fc45`). The canonical protocol is authoritative for operation names — this document's `removeCachedTemplate`-only boundary is historical. The "easy-to-find folder" item (Q10) remains a policy decision tracked in [outstanding-work.md](outstanding-work.md). Kept for evidence; not new implementation work.

Status: **integration blocker** — the current Code UI exposes downloaded-package removal, but the Backend API only removes imported/local packages. This document records the verified boundary; it is not an implementation approval.
Evidence: Code `origin/main` at `560ce80597ee5b865120d8dff3b790f85689d625`; Backend `origin/main` at `9bf399fca636034ac3c8f8a70bc1009ef6f538ed`.
Repo: `fXrazor/cloudforge-code` (desktop). A matching Backend/protocol change or a Code-side guard is needed before claiming downloaded removal works end to end.

## What Dale asked for

1. An option to **remove or delete a template** from **My Library** and from **Downloaded**.
2. The stored template **packages should live in an easy-to-find folder on the PC**, so a person can find, copy, back up, or download them separately (outside the app).
3. Packages should be **downloadable separately** (get a single template's `.cftemplate.zip` without going through the whole catalogue).

This is split off from the main `HANDOFF.md` on purpose so it can be picked up on its own.

## What already exists (reuse, do not rebuild)

- **Service (Rust):** `removeCachedTemplate { templateId, version }` removes a stored local/imported package. The desktop client is in `src/templates/model.ts`.
- **Service:** `listTemplateSources` reports the official catalogue status and the local/removable state (`TemplateSourceInfo.removable`).
- **Package export/download:** the details menu offers separate **Export package…** and **Download…** actions. The service returns exact bytes for built-in, cached online, and local packages; Download defaults to the user's Downloads folder. An uncached online template is not fetched individually.
- **My Library removal:** the Versions tab offers **Remove…** per local version. The current Code menu also exposes **Remove from Downloaded…** for remote templates, but the Backend operation it calls is local/imported-only; the remote action is not supported end to end.
- **Store:** imported packages are held by the service's local store; signed online packages are held by its separate online store. Both are under the service data directory, whose exact path is resolved by the service; the desktop side only sees ids and versions.

## Verified service boundary

The existing removal method does **not** remove an online Downloaded package. Code presents the remote remove action and sends the remote template ID/version to `removeCachedTemplate`. Backend `remove_cached_template` calls `LocalStore::remove`, whose store is `<service_data_dir>/templates/local/<id>/<version>/`; online catalogue packages are read from a separate `OnlineStore`. `listTemplateSources` also reports the `cloudforge-official` source as `removable: false` (only the imported `local` source is removable). The Backend therefore cannot remove the online cache entry, and the Code action cannot succeed for a remote package.

The integration needs either a reviewed Backend operation/protocol contract for removing one online cached package, with defined refresh behavior, or a Code-side guard that hides/disables the action while the service reports the source as non-removable. Do not claim removal works based on the current method.

Rechecked after fetching Backend `origin/main`: the official source remains non-removable, removal still targets `LocalStore`, and `refreshTemplateCatalogue` downloads the newest version of each indexed template rather than an individual selection. `exportTemplatePackage` can export a cached online package, but cannot fetch an uncached one. The existing **Open templates folder** UI opens extension `globalStorageUri`, not the service-owned package directory. The next step is for the integration owner to decide the removal contract and user-visible folder ownership before claiming those behaviors complete.

## Gaps to close (the actual work)

### A. Make Remove from Downloaded interoperable
- Code already exposes a remote remove action and calls `removeCachedTemplate`, but that Backend operation is local/imported-only and the official source is marked non-removable.
- Before claiming completion, either add and document a Backend operation with tests or guard the Code action using the supported source capability. The remote action must remove only the local online cache, not the catalogue.
- Keep confirmation wording explicit that only this PC's cached copy is removed and can be fetched again; test the end-to-end operation against the canonical service.

### B. Easy-to-find package folder on the PC
- The current **Open templates folder** button opens the extension's `globalStorageUri`; the canonical package store is service-owned, so this is not evidence that the actual packages folder is open.
- Decide on a user-facing folder and ownership. If the service owns the canonical store, expose its path through an approved Backend API rather than guessing it in the extension.
- Decide ownership: if the service owns the canonical store, the desktop should ask the service for the folder path (new tiny method or extend `listTemplateSources`) rather than guessing. Keep the guarded filesystem/process work in Rust per the repo rules.

### C. Download a single package separately
- The single-package **Download…** action exists and saves a cached package to a user-selected path, defaulting to Downloads. It uses `exportTemplatePackage` and preserves the package SHA-256.
- This downloads a copy of a package already present in the service cache. It does not fetch an individual not-yet-cached template from the online catalogue.

## Suggested slices (small, verifiable)

1. **Downloaded Remove** — unresolved: the Code UI exposes the action, but the current Backend operation is local/imported-only. Implement and document a matching Backend method/protocol or guard the unsupported Code action, then test against the canonical service.
2. **Open templates folder** — unresolved: have the service expose its canonical store path or provide a separately named user-facing export folder.
3. **Single-package download** — implemented for packages already in the service cache; a separate fetch for a not-yet-cached online template is not supported by the current service API.

Keep Code and Backend work in separate worktrees and behind the existing strict parsers. Reconcile this status with both repository handoffs before implementing a cross-repository change.

## Files likely touched

- `resources/templates/library.js` — Downloaded card/details actions, "Open templates folder", "Download…".
- `src/templates/libraryHtml.ts` / `libraryProtocol.ts` — any new message types (strict parse).
- `src/templates/store.ts` — reload after remove; expose the folder path if the service provides it.
- `src/templates/model.ts` — reuse `removeCachedTemplate`; add a parser if a folder-path method is added.
- `src/extension.ts` / `canvasPanel.ts` — open-folder command if driven from the host.

## Checks before shipping each slice

- Extension `node --test test/*.test.ts` (currently 221/221 on main).
- `tsc -p extensions/cloudforge/tsconfig.json --noEmit` clean.
- Studio `tsc --noEmit` and `node --test src/*.test.ts` if Studio changes are needed.
- Installed-Workbench click-through: remove a downloaded template (it disappears and can be re-downloaded), open the templates folder, download one package to a chosen folder and confirm the SHA-256 matches the stored one.

## Open decisions for Dale

- Folder location: Documents `CloudForge/Templates` vs. keeping the service store and only adding a "reveal" that copies out. (Recommend a real, user-facing folder.)
- Should "Remove" on a downloaded template also remove it from the online catalogue cache only, or offer "remove the downloaded copy" vs. "hide from the list"?
- Whether the folder path is owned by the service (Rust) or the desktop.