# Handoff (backend/protocol): template store path and single-template download

> **Reconciled 4 December 2026 (Q19).** The single-template download gap is now closed with the canonical operation names, not the proposed `downloadTemplate`: desktop wires `downloadOnlineTemplatePackage` (download one not-downloaded official package) and `listOnlineTemplatePackages` (browse with `downloaded`/`notDownloaded` availability) in `14ddbd5fc45`, and removal uses `removeOnlineTemplatePackage` (`1560d0bff93`). The canonical [service protocol](../../Z:/CloudForge-Backend/docs/protocol/cloudforge-service-v1.md) is authoritative — `downloadTemplate` as named here was never added and must not be. The store-path/folder item (Q10) remains a policy decision in [outstanding-work.md](outstanding-work.md). Kept for evidence; not new implementation work.

Status: **proposal for the Rust service + canonical protocol.** Documentation only; no code change.
Author: Claude, 1 December 2026. Base: desktop `origin/main` at `8ae7b13ef22`.
Repos: protocol + implementation belong in **`fXrazor/cloudforge-backend`** (the protocol stays in the Rust repo). Desktop wiring lives in **`fXrazor/cloudforge-code`** (`extensions/cloudforge`).

These two small service methods finish the "remove/delete + easy-to-find package folder + download separately" stage. The desktop slices (Remove from Downloaded, Open templates folder, Download a stored package) are already on `main`; both remaining gaps need the service because it owns the template store.

## Background: what the desktop already has

- `removeCachedTemplate { templateId, version }` → `{ removed: true }` (used by Remove from Downloaded / My Library).
- `exportTemplatePackage { templateId, version }` → `{ fileName, bytes, sha256 }` (used by Export… and Download… of a **stored/cached** package).
- `listTemplateSources` → per-source `{ id, name, trust, templateCount, offline, removable }` and the online catalogue status.
- Desktop "Open templates folder" currently opens the extension's `globalStorageUri` because the real store path is service-owned. Desktop "Download…" only works for a package already in the cache.

## Method 1: `templateStorePath`

**Purpose:** let the desktop open the *real* folder where `.cftemplate.zip` packages are stored, so a person can find/copy/back up/download them separately.

**Request:** `{}`
**Response:** `{ path: string }` — the absolute path of the template store directory on this PC (e.g. `C:\Users\<user>\AppData\Roaming\CloudForge\templates` or wherever the service writes the cache). The path must be a real, existing directory the service owns.

**Semantics / safety:**
- Read-only; returns a path, never file contents.
- The path is local and non-sensitive (no secrets, no user ids beyond the OS account already implied by the home dir).
- If the store does not exist yet, the service may create it and return the path, or return `NOT_FOUND` and the desktop falls back to `globalStorageUri`.

**Desktop wiring (cloudforge-code):**
- `src/templates/model.ts`: add `templateStorePath(): Promise<TemplateResult<{ path: string }>>` calling `templateStorePath` (strict parser: non-empty string, absolute path).
- `src/templates/index.ts`: `cloudforge.templates.openFolder` uses the returned path (`env.openExternal(Uri.file(path))`), falling back to `context.globalStorageUri` on `NOT_FOUND`/failure.
- Allowlist the method in the workbench channel (`cloudForgeServiceChannel.ts`) and add it to the protocol doc row.

## Method 2: `downloadTemplate`

**Purpose:** download/cache a single **online** template by id/version (so "Download…" works for a template not yet in the cache), then the desktop saves the bytes.

**Request:** `{ templateId: string, version?: string }` (version optional → newest available).
**Response:** `{ fileName: string, bytes: string /* base64 */, sha256: string }` — same shape as `exportTemplatePackage`, so the desktop reuses the same save + SHA-256 display. The template is now cached (appears in Downloaded).

**Semantics / safety:**
- Network + filesystem are service-owned and guarded; the desktop never handles URLs or raw responses.
- Verifies the signed catalogue / package hash before caching (same checks as the online refresh); refuses unsafe or signature-mismatched packages.
- Idempotent: if already cached, returns the stored bytes without re-downloading.
- Errors: `NOT_FOUND` (id/version not in the catalogue), `OFFLINE`/`NETWORK` (cannot reach the source), `UNSAFE` (failed checks), `SIG_MISMATCH`.

**Desktop wiring (cloudforge-code):**
- `src/templates/model.ts`: add `downloadTemplate(templateId, version?)` → `TemplateResult<TemplatePackageExport>` (reuse `parseTemplateExport`).
- `src/templates/index.ts` / `myLibrary.ts`: `downloadTemplatePackage` calls `client.downloadTemplate(...)` first (so a not-yet-cached online template is fetched), then writes the bytes via the Downloads-default save dialog. Keep the current `exportPackage` path for already-stored packages.
- Allowlist `downloadTemplate` in the workbench channel + protocol doc row.

## Protocol / versioning

- Protocol stays **1** (additive methods; no breaking change). Add both rows to `docs/protocol/cloudforge-service-v1.md` with request/response schemas.
- Record the exact service commit, protocol version, architecture and executable SHA-256 in the build manifest when packaged.

## Checks before shipping

- Rust: `cargo test -p cloudforge-service templates` on Windows; the new methods get unit tests (path is absolute + exists; download caches + is idempotent + refuses bad sig/unsafe).
- Desktop: extension `node --test test/*.test.ts` (currently 231/231), `tsc --noEmit`, esbuild bundle.
- Installed Workbench: "Open templates folder" opens the service store; "Download…" on a not-yet-cached online template caches it (shows in Downloaded) and saves a `.zip` whose SHA-256 matches.

## Open decisions for Dale

- Store location: a fixed `CloudForge/templates` under the user's AppData, vs. the current internal cache path (recommend a stable, user-facing path).
- Should `downloadTemplate` also work for My Library (local) ids, or only online? (Recommend: online only; local uses Export.)
- Whether "Download…" should auto-open the folder after saving.