# Handoff: remove/delete templates and an easy-to-find package folder

Status: **proposal / next stage** — documentation only. No code change in this commit.
Author: Claude, 1 December 2026. Base: `origin/main` at `3403788cb08`.
Repo: `fXrazor/cloudforge-code` (desktop). No Rust change expected (the service method already exists).

## What Dale asked for

1. An option to **remove or delete a template** from **My Library** and from **Downloaded**.
2. The stored template **packages should live in an easy-to-find folder on the PC**, so a person can find, copy, back up, or download them separately (outside the app).
3. Packages should be **downloadable separately** (get a single template's `.cftemplate.zip` without going through the whole catalogue).

This is split off from the main `HANDOFF.md` on purpose so it can be picked up on its own.

## What already exists (reuse, do not rebuild)

- **Service (Rust, unchanged):** `removeCachedTemplate { templateId, version }` returns `{ removed: true }`. Parsed in `src/templates/model.ts` (`removeCachedTemplate`, around line 654). This already deletes a cached/downloaded package.
- **Service:** `listTemplateSources` reports the official catalogue status and the local/removable state (`TemplateSourceInfo.removable`).
- **Export (already shipped):** the My Library details page and the Versions tab already have **Export…** (`exportTemplatePackage`) and **Remove…** per version. So My Library removal + per-version export exist today.
- **Store:** the local template cache and the imported/downloaded packages live under the extension's global storage on this PC (the same place `importTemplatePackageFile` and the 30 imported packages went). The exact path is resolved by the service; the desktop side only sees ids and versions.

## Gaps to close (the actual work)

### A. Remove from Downloaded
- The Versions tab has Remove for **My Library** (`source: 'local'`). **Downloaded** templates (`source: 'remote'`) have no Remove action in the card or details.
- Add a **Remove…** action to Downloaded cards and the details header that calls `removeCachedTemplate` for that `id`/`version`, confirms, then reloads the list (`store.load(true)`).
- Respect `TemplateSourceInfo.removable` — only offer Remove where the source is removable.
- Confirm dialog wording must say it deletes the stored package on this PC and does not touch the online catalogue (it can be downloaded again).

### B. Easy-to-find package folder on the PC
- Today packages are buried in extension global storage. Add a predictable, user-facing location, for example a `CloudForge/Templates` folder under the user's Documents (or a path shown in the UI), where downloaded/imported `.cftemplate.zip` files are also written (a copy) or referenced.
- Surface the path in the UI: a **"Open templates folder"** button (Template Library hero and/or the My Library and Downloaded shelves) that opens the folder with `vscode.env.openExternal(Uri.file(path))` (or a service call if the service owns the path).
- Decide ownership: if the service owns the canonical store, the desktop should ask the service for the folder path (new tiny method or extend `listTemplateSources`) rather than guessing. Keep the guarded filesystem/process work in Rust per the repo rules.

### C. Download a single package separately
- Add a **Download…** action (alongside Export…) that writes just that template's `.cftemplate.zip` to a chosen folder (reuse `exportTemplatePackage`, which already returns the stored bytes so the SHA-256 matches).
- For a not-yet-downloaded online template, this is effectively "download this one now"; for a downloaded one, it is "save a copy".

## Suggested slices (small, verifiable)

1. **Downloaded Remove** — DONE (desktop, `main`). The details ⋯ menu now shows **Remove from Downloaded…** for `source: 'remote'` templates; `cloudforge.templates.remove` accepts remote (only `builtin` is refused) with Downloaded-specific confirm/success wording, calls `removeCachedTemplate`, and reloads. `data-remove` was already generic. Verified: `node --check library.js`, extension 221/221, `tsc --noEmit`. Remaining: Chromium click-through (remove a downloaded template, confirm it can be re-downloaded).
2. **Open templates folder** — DONE (desktop, `main`), with a caveat. The Template Library hero now has an **Open templates folder** button → `cloudforge.templates.openFolder` → `env.openExternal(context.globalStorageUri)` (the extension's data folder on the PC, e.g. `%APPDATA%/…/User/globalStorage/cloudforge.cloudforge`). New `openFolder` webview message (strict-parsed). Verified: `node --check library.js`, extension 221/221, `tsc --noEmit`. **Caveat / follow-up:** the canonical `.cftemplate.zip` store is service-owned (the broker passes no data dir), so this opens the extension folder, not necessarily the service store. To open the real package folder, add a small Rust method (e.g. `templateStorePath`) or have the service write packages under `globalStorageUri` — coordinate in `fXrazor/cloudforge-backend` + the canonical protocol.
3. **Download…** — DONE (desktop, `main`). A **Download…** details-menu item saves a single template's `.cftemplate.zip` to a chosen folder, defaulting to the user's **Downloads** folder (easy to find), reusing `exportTemplatePackage` (now `kind: 'export' | 'download'`; Download uses the Downloads default + "Download" labels, Export keeps the workspace default). New `download` webview message (strict-parsed) → `cloudforge.templates.download`. Verified: `node --check library.js`, extension 231/231, `tsc --noEmit`. Remaining: Chromium click-through. **Note:** this saves a *stored/cached* package; a true "download a not-yet-cached online template" needs a service method (Rust) — documented as a follow-up.

Keep each slice desktop-only and behind the existing strict parsers. No Rust change unless the folder path must come from the service (then coordinate the method in `fXrazor/cloudforge-backend` and the canonical protocol first).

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