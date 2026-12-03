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
| **Minor Audit Observations (No assets modified per T26)** | 1. Legacy unused `extensions/cloudforge/resources/providers/terraform-mark.svg` remains on disk with 0 references — safe to remove in a separate cleanup PR.<br>2. `resources/providers/providers-mark.svg` uses fixed `stroke="#8B5CF6"`; VS Code masks Activity Bar icons natively, while the Provider Library `<img src>` renders `#8B5CF6` directly — verify ≥3:1 non-text contrast in light/dark/high-contrast themes during live Workbench inspection. | **Advisory** |
| **Live Screen-Reader & High-Contrast Click-Through** | Live Windows Narrator/NVDA traversal and visual light/dark/high-contrast verification inside the running Code OSS Workbench have **not yet been executed** in this worktree. | **Not run (Required before release)** |

---

## 4. Remaining Release Gates & Open Items (`T27`)

1. **Live Windows Code OSS Workbench Smoke (Required before shipping installer):**
   - Build/stage `cloudforge-service.exe` from `CloudForge-Backend` `589109a` using `build/cloudforge/serviceArtifact.ts` and `build/cloudforge/package-win32-x64.ps1`, verify with `serviceArtifact.ts --verify`, and run live Workbench click-through covering:
     - Live unsaved `.tf` projection → syntax-invalid stale retention → recovery (`M3`),
     - Simultaneous Studio + raw editor same-field conflict review & one-step undo (`M4 T10`–`T12`),
     - Source-backed guidance cards, red Project panel error dots, and Errors/Warnings filter tabs (`M6 T17`),
     - `VariablePanel` Terraform/OpenTofu precedence disclosure with disk `.tfvars` filenames and `OutputsPanel` 3-section metadata separation (`M6 T19`–`T21`),
     - `CloudForge: Lint Architecture (TFLint & Trivy)` with local `tflint`/`trivy` on `PATH` and missing-binary fallback,
     - Providers sidebar & Provider Library keyboard, screen-reader, and light/dark/high-contrast visual verification (`T26`).
2. **Electron-Main Runtime Harness:** `src/vs/code/test/electron-main/cloudForgeServiceChannel.test.ts` passed `tsc --noEmit` (`src/tsconfig.json`); runtime execution requires a compiled `out/` + `.build/electron` test runner.
3. **Separate Open Blockers Outside M2–M7 Scope (Preserved Unchanged):**
   - Remote Downloaded template removal (`removeCachedTemplate`) still requires a separate Backend/protocol contract (recorded in `docs/cloudforge/terraform-workspace/README.md`).
   - Brand trademark clearance for official HashiCorp Terraform / OpenTofu marks remains unapproved; neutral icon + explicit text fallback stays in force.
   - `CF-SDK-001` Cloud SDK remains documentation-only (Gates B–G not authorized).
