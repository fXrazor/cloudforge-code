# Milestone M7: Integrated Verification & Release Readiness Report (`T23`–`T27`)

**Date:** 3 December 2026  
**Cross-Repo Integration Baseline:**
- **CloudForge Code (Desktop):** branch `fXrazor/m7-integrated-verification`, based on `origin/main` `03553c8f1c82` (includes Milestones M2–M6 + Opt-In Local TFLint & Trivy Linting PR #37)
- **CloudForge Backend (Rust Service):** `origin/main` `589109a` (includes Stage 14 `projectEphemeralSnapshot` PR #14 + M6 `T19` variable provenance & filename-only `.tfvars` metadata PR #19)
- **Canonical Service Protocol:** `cloudforge-service-v1` (protocol version `1`, additive Stages 2–14)
- **Gate G Authorization Status:** Automated cross-repo verification (`T23`–`T25`), source-backed accessibility/brand audit (`T26`), and handoff reconciliation (`T27`) are complete. **Explicit product release / installer packaging authorization remains separate** pending live Windows Workbench click-through against a staged build packaging Backend `589109a` (see *Remaining Release Gates* below).

---

## 1. Automated Verification Matrix (`T23`–`T25`)

| Task | Scope Verified | Evidence / Test Artifacts | Result |
| --- | --- | --- | --- |
| **T23** | Valid, invalid, and stale live-buffer projection across Backend Stage 14 fixtures (`valid-overlay.json`, `invalid-syntax-fails-closed.json`, `rejected-inputs.json`), `.tfvars` metadata-only redaction, dirty-buffer save blocking, `BufferSnapshotCoordinator` cancellation & newest-only delivery, and Studio `LiveProjectionState` stale retention + out-of-order rejection | [m7IntegratedVerification.test.ts](../../../extensions/cloudforge/test/m7IntegratedVerification.test.ts), [m7IntegratedReconciliation.test.ts](../../../extensions/cloudforge/studio/src/m7IntegratedReconciliation.test.ts), Backend `stage14_ephemeral_snapshot.rs`, `check-fixtures.mjs` | **PASS** (real Backend `589109a` Stage 14 fixtures parsed; zero `forbiddenInResponses` secret leakage; invalid syntax fails closed with `graph: undefined` / `resourceValues: undefined`) |
| **T24** | Single `Architecture` draft + semantic undo history across non-overlapping live rebase (zero per-keystroke undo entries), simultaneous same-field conflict detection & Studio preservation, sensitive conflict redaction, explicit one-step undoable resolution (`undo` restores prior single-model state), `T11` structured expression (`varRef`) attribution, preserved unsupported HCL (`custom_tags`), fail-closed `buildChangeReviewSummary` (`UNRESOLVED_CONFLICTS` & `DIRTY_EDITOR_BUFFER`), and M6 `T20`–`T21` Terraform vs. OpenTofu precedence + metadata-only outputs (`runtimeState: unavailable`) | [m7IntegratedReconciliation.test.ts](../../../extensions/cloudforge/studio/src/m7IntegratedReconciliation.test.ts), `sourceConflicts.test.ts`, `historyRebase.test.ts`, `changeReview.test.ts`, `variableProvenance.test.ts` | **PASS** |
| **T25** | Deterministic Terraform (`registry.terraform.io`) vs. OpenTofu (`registry.opentofu.org`) registry host separation, public page URL mapping (`registry.terraform.io/providers/...` vs. `search.opentofu.org/provider/...`), rejection of unapproved hosts and implicit/unpinned webview actions (`download` with `latest`, `install`, short addresses), and strict 4-way artifact taxonomy (`provider`, `schema`, `module`, `template`) | [m7IntegratedVerification.test.ts](../../../extensions/cloudforge/test/m7IntegratedVerification.test.ts), [providersView.test.ts](../../../extensions/cloudforge/test/providersView.test.ts) | **PASS** (zero live network downloads during browse) |

---

## 2. Fresh Full-Stack Suite Counts (1,014 / 1,014 Passed)

All suites ran fresh after the final edits on 3 December 2026:

| Repository / Component | Command / Target | Passed | Failed |
| --- | --- | ---: | ---: |
| **Backend (Rust `589109a`)** | `cargo test --locked --manifest-path service/Cargo.toml` (238 lib + 60 integration) | **298** | **0** |
| **Backend Quality & Protocol** | `cargo clippy --locked --all-targets -- -D warnings`, `cargo fmt --check`, `node docs/protocol/fixtures/check-fixtures.mjs` (52 fixtures across Stages 2–14) | **Clean** | **0** |
| **Desktop Packaging Tool** | `node --test build/lib/test/cloudforgeServiceArtifact.test.ts` | **73** | **0** |
| **Desktop Extension** | Full 44-file suite (`CLOUDFORGE_REPO=E:\Orca\CloudForge-Backend\gate-b-ephemeral-snapshot`) + `tsc --noEmit` + `esbuild.mts` | **272** | **0** |
| **Desktop Studio** | Full 48-file suite + `pnpm check` + `pnpm build:webview` | **371** | **0** |
| **Desktop Electron-main / Client** | `tsc --project ./src/tsconfig.json --noEmit --skipLibCheck` | **Clean** | **0** |

---

## 3. Sidebar Accessibility & Brand-Fallback Audit (`T26`)

Source-backed audit of the Providers Activity Bar container, split sidebar views, Provider Library webview, and new M6/linting diagnostic surfaces:

| Criterion | Verified Source Evidence | Status |
| --- | --- | --- |
| **Brand Fallback (Gate A #9)** | `extensions/cloudforge/package.json:1587-1590` binds `cloudforge-providers` Activity Bar container to neutral geometric icon `resources/providers/providers-mark.svg` (`aria-hidden="true"`). `git grep "terraform-mark" -- extensions/cloudforge/` returns **0 references**. No unapproved HashiCorp or OpenTofu trademark artwork is shipped in the sidebar or Provider Library. | **PASS (Source-verified)** |
| **Explicit Localized Labels** | `package.nls.json:104-108` labels the container `"Providers"` and its four collapsible views `"In This Architecture"`, `"Downloaded"`, `"Terraform Registry"`, and `"OpenTofu Registry"`. `providersView.ts` and `library.js` display visible registry host badges (`Terraform Registry` / `OpenTofu Registry`) rather than icon- or color-only cues. | **PASS (Source-verified)** |
| **Target Sizing & Focus Indicators** | `resources/providers/library.css:11-15,37` sets `min-height: 28px` on `.provider-tabs button` and `.provider-choice` (exceeding WCAG 2.2 AA 24×24 CSS px), `min-height: 24px` on `.provider-taxonomy summary`, and `outline: 2px solid var(--focus); outline-offset: 1px` on `:focus-visible`. | **PASS (Source-verified)** |
| **Accessible Names, Roles & Live Status** | `resources/providers/library.js:139,171,177,209,215-218` uses `<nav aria-label="Provider library views">`, `aria-pressed` on view tabs and provider choices, `role="status"` on empty/loading/offline notices, explicit `<label>` bindings for search inputs, and `alt=""` on decorative `providers-mark.svg`. Studio `IssuesPanel.tsx:90` uses `role="tablist"` / `aria-label="Filter issues by severity"`; `OutputsPanel.tsx:25,34,61` uses labeled `<section>` landmarks. | **PASS (Source-verified)** |
| **Theme Token Inheritance** | `library.css` uses CSS custom properties (`--fg`, `--fg-strong`, `--muted`, `--border`, `--border-strong`, `--focus`, `--select`, `--hover`, `--ok`, `--warn`, `--info`) rather than hardcoded light/dark surfaces. | **PASS (Source-verified)** |
| **Minor Audit Observations (Resolved / Measured)** | 1. Legacy unused `extensions/cloudforge/resources/providers/terraform-mark.svg` (0 references) **removed** in follow-up polish branch `fXrazor/gate-g-live-smoke-and-polish`.<br>2. `resources/providers/providers-mark.svg` `#8B5CF6` WCAG non-text contrast measured at **4.23:1** on `#ffffff` (light), **3.94:1** on `#1e1e1e` (dark), and **4.96:1** on `#000000` (high-contrast dark) — all exceed the WCAG 2.2 AA **3:1** non-text threshold. | **PASS (Verified)** |
| **Live Browser & A11y Smoke** | Headless Chromium Playwright verified Provider Library (`providers-mark.svg` loaded with `alt=""`, 4 registry tabs with `minTabHeight: 28px`, `aria-pressed` transitions, `registry.opentofu.org` browse without downloads, `<details>` taxonomy disclosure, 0 errors) and compiled Studio webview (invalid-stale banner, `role="tablist"` severity filter, `section.guidance-card`, `VariablePanel` `ephemeral`/`nullable = false`/`prod.auto.tfvars` disclosure, `OutputsPanel` 3-section metadata redaction, 0 errors). Live native Narrator/NVDA screen-reader traversal inside a packaged Windows desktop remains a final pre-distribution check. | **PASS (Chromium live) / Native AT pending installer** |

---

## 4. Gate G Live End-to-End Smoke Verification (3 December 2026)

Executed without mocks against the compiled release Rust service, local `tflint`, and headless Chromium:

| Check | Artifact / Runtime | Live Verified Result |
| --- | --- | --- |
| **Release Rust Service Build & Staging** | `cloudforge-service.exe` built with `CLOUDFORGE_SERVICE_COMMIT=e3db57778b56c501934c0266e7ab528a42609761`, size **10,332,672 bytes**, SHA-256 `3bb72e0950d0dbfa67534e83a7f4dd4b97ea4b67d9c4b03f4dd1964f0e2caeb8` | **PASS** — `node build/cloudforge/serviceArtifact.ts` staging and `--verify` both exited `0` (PE32+/AMD64, manifest JSON, SHA-256, desktop/service commits verified) |
| **Live Framed JSON-RPC Stdio (`cloudforge-service.exe`)** | `initialize` (protocol `1`), `openWorkspace`, `readArchitecture`, `readResourceValues`, Stage 14 `projectEphemeralSnapshot` (valid overlay, invalid syntax overlay, stale revision) | **PASS** — `diskNodes: 1` → `liveNodes: 2` without touching disk; `readResourceValues` returned `nullable: false`, `ephemeral: true`, `{ kind: "redacted" }` default, and filename-only `prod.auto.tfvars` (`autoLoaded: true, redacted: true`); invalid overlay failed closed (`status: "invalid"`, `graph: undefined`, `resourceValues: undefined`); stale revision rejected with `-32005 STALE_SOURCE`; **0 canary secrets leaked** |
| **Live Opt-In Architecture Linting** | Local `tflint.exe 0.66.0` + absent `trivy` via `lintWithTflint` / `scanWithTrivy` / `normalizeLintFindings` | **PASS** — `tflint` returned `status: "ok"` with **4 real warnings** (`terraform_required_providers`, `terraform_required_version`, `terraform_unused_declarations`) and exact file/line locations; missing `trivy` resolved `{ status: "unavailable" }` cleanly |
| **Live Chromium Provider Library & Compiled Studio** | Headless Chromium Playwright serving `resources/providers/library.js` + `media/studio/studio.js` fed with real `cloudforge-service.exe` responses | **PASS** — `staleBannerVisible: true`, `severityTablistVisible: true`, `guidanceVisible: true`, `varEphemeralVisible: true`, `tfvarsFilenameVisible: true`, `outputsPanelVisible: true`, `outputsRedactedAndUnavailable: true`, **0 console/page errors**, **0 canary secrets in DOM** |

---

## 5. Remaining Packaging Prerequisite & Separate Open Items (`T27`)

1. **Windows Installer Packaging (`package-win32-x64.ps1`):** Not run on this host because Inno Setup (`iscc`) is not installed (`signtool.exe` is present). Once Inno Setup is available, package from a clean `main` checkout with:
   ```powershell
   .\build\cloudforge\package-win32-x64.ps1 `
     -ServiceExecutable "E:\Orca\CloudForge-Backend\gate-b-ephemeral-snapshot\service\target\release\cloudforge-service.exe" `
     -ServiceCommit "e3db57778b56c501934c0266e7ab528a42609761" `
     -ServiceSha256 "3bb72e0950d0dbfa67534e83a7f4dd4b97ea4b67d9c4b03f4dd1964f0e2caeb8"
   ```
2. **Electron-Main Runtime Harness:** `src/vs/code/test/electron-main/cloudForgeServiceChannel.test.ts` passed `tsc --noEmit` (`src/tsconfig.json`); runtime Mocha execution requires a compiled `out/` + `.build/electron` harness.
3. **Separate Open Blockers Outside M2–M7 Scope (Preserved Unchanged):**
   - Remote Downloaded template removal (`removeCachedTemplate`) still requires a separate Backend/protocol contract (recorded in `docs/cloudforge/terraform-workspace/README.md`).
   - Brand trademark clearance for official HashiCorp Terraform / OpenTofu marks remains unapproved; neutral `providers-mark.svg` + explicit text fallback stays in force.
   - `CF-SDK-001` Cloud SDK remains documentation-only (Gates B–G not authorized).
