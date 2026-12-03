# Implementation Plan: Source-Backed Next-Step Guidance (M6 T17), Project Error Dots & Errors/Warnings Separation

**Approved Specification:** [SPEC-source-backed-guidance.md](../spec/SPEC-source-backed-guidance.md)  
**Branch:** `fXrazor/m6-t17-next-step-guidance` (based on `origin/main` `96db37b22b04`)  
**Scope:** Desktop Studio + Extension Project/Status views; zero Rust backend, canonical protocol, network, or AI calls.

---

## 1. Studio Source-Backed Next-Step Guidance (`M6 T17`)

- **Pure engine (`extensions/cloudforge/studio/src/nextStepGuidance.ts` + `nextStepGuidance.test.ts`):**
  - Exports `GuidanceEvidenceClass`, `GuidanceFreshness`, `GuidanceActionKind`, `NextStepGuidance`, `evaluateArchitectureGuidance(...)`, and `evaluateResourceGuidance(...)`.
  - Strict deterministic priority order (conflicts → invalid-stale buffer → stale disk drift → live unsaved buffers → origin-aware errors with staleness → unsaved Studio draft → readiness/lockfile → unavailable evidence → clean baseline with explicit non-execution boundary).
  - Resource-level guidance checks resource conflicts, dirty/invalid file buffer, resource diagnostics, preserved unsupported HCL (`hasTerraformExtras`) / unavailable schema, and clean schema-backed state (citing live pinned schema version vs. bundled catalogue).
  - Secret-safe: never echoes raw setting/variable values.
- **Contextual UI (`extensions/cloudforge/studio/src/NextStepGuidanceCard.tsx`):**
  - Renders concise title, `why`, text provenance badges (`evidenceClass`, `freshness`, `sourceIdentity`), explicit *"What this does not establish"* boundary note, and optional navigation-only action button.
  - Wired at the top of `IssuesPanel.tsx` (architecture-level) and inside `ResourceWorkspace.tsx`'s **Checks** tab (resource-level).

## 2. Clear Errors vs. Warnings Separation in Studio Topbar, Inspector Tab & `IssuesPanel`

- **`extensions/cloudforge/studio/src/App.tsx`:**
  - Add `issueFilter: 'all' | 'error' | 'warning'` state (default `'all'`).
  - Update `showIssues(filter?: 'all' | 'error' | 'warning')` so clicking the topbar's **`N errors`** button opens `IssuesPanel` directly on **Errors**, clicking **`N warnings`** opens directly on **Warnings**, and clicking **No errors** / Inspector tab opens **All**.
  - Update the Inspector header tab button (line 1579): instead of lumping into `Issues (N)`, display distinct **error** and **warning** pill badges (`errorCount` red dot/pill, `warningCount` amber pill) with accessible `aria-label` naming exact error and warning counts separately.
- **`extensions/cloudforge/studio/src/VisualTopbar.tsx`:**
  - Change `onIssues` signature to `(filter?: 'all' | 'error' | 'warning') => void`, passing `'error'` from the errors button, `'warning'` from the warnings button, and `'all'` from the clean/compact-menu button.
- **`extensions/cloudforge/studio/src/IssuesPanel.tsx`:**
  - Add an accessible segmented filter bar (`All (E+W)`, `Errors (E)`, `Warnings (W)`) with distinct error vs. warning icon/color/text styling so warnings never visually blend into errors.
  - Render `<NextStepGuidanceCard />` above the filter bar.

## 3. Visual Error Dot Markers Next to Architectures in Project Panels & Project Status

- **Pure status marker helper (`extensions/cloudforge/src/project/model.ts` + `test/architectureStatus.test.ts`):**
  - `ArchitectureDiagnosticCounts { readonly errors: number; readonly warnings: number }`
  - `describeArchitectureMarker(counts, active, readable)`: returns `{ icon, color, description, tooltip }` so:
    - Any architecture with `errors > 0` gets a red dot (`icon: 'circle-filled'`, `color: 'problemsErrorIcon.foreground'`) and explicit separate error & warning counts in `description`/`tooltip` — even when `active` is true!
    - Any architecture with `errors === 0 && warnings > 0` gets an amber warning marker (`icon: 'warning'`, `color: 'problemsWarningIcon.foreground'`) and explicit warning count.
    - Clean / unread architectures keep the purple/default `type-hierarchy` icon.
- **Project trees (`extensions/cloudforge/src/project/projectsView.ts`, `controller.ts`, `index.ts`, `extension.ts`):**
  - Add optional `getArchitectureDiagnostics?(workspaceId: string, architectureId: string)` and `onDidChangeDiagnostics?: Event<void>` to `GraphHost`.
  - Track per-architecture error/warning counts in `extension.ts` (from both graph diagnostics and CLI validate findings inside `syncProblems`, cleared when workspace changes) and refresh `ProjectsViewProvider` (`cloudforge.projects` & `cloudforge.panel.projects`) whenever diagnostics update.
- **Project Status sidebar & webview (`extensions/cloudforge/src/sidePanel/sidePanel.ts`, `sidePanel/model.ts`, `test/sidePanel.test.ts`):**
  - Update `statusRoots` in `sidePanel.ts` to show the red error dot (`circle-filled` + `problemsErrorIcon.foreground`) whenever `row.diagnostics?.errors > 0` (even when `row.active`), amber warning (`warning` + `problemsWarningIcon.foreground`) when warnings > 0 with 0 errors, and `Active · N errors · M warnings` in description.
  - Update `buildStatusHtml` in `sidePanel/model.ts` to place a visual status dot (`.arch-dot.is-error` / `.is-warning` / `.is-ok`) right next to each architecture name while preserving all existing HTML test contracts.

---

## Verification Plan

1. RED TDD tests: `studio/src/nextStepGuidance.test.ts` and `extensions/cloudforge/test/architectureStatus.test.ts` (+ status-dot assertion in `test/sidePanel.test.ts`).
2. GREEN implementations across Studio and Extension.
3. Full fresh verification:
   - Studio `check` (`tsc --noEmit`) & `build:webview` (`node build.ts --stage-media`)
   - Extension `tsc -p extensions/cloudforge/tsconfig.json --noEmit` & `esbuild.mts`
   - Full Studio unit tests (45 files)
   - Full Extension unit tests (`CLOUDFORGE_REPO=Z:\CloudForge-Backend`, 42 files)
   - `git diff --check`
4. Update `GATE-A-DECISIONS.md` and `HANDOFF.md`, commit, push, open PR, and merge into `origin/main`.
