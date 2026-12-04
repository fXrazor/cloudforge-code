# Implementation Plan: Opt-In Local Architecture Linting with TFLint & Trivy

**Approved Specification:** [SPEC-optin-tflint-trivy-linting.md](../spec/SPEC-optin-tflint-trivy-linting.md)  
**Branch:** `fXrazor/optin-tflint-trivy-linting` (based on `origin/main` `775807486e60`)  
**Scope:** Desktop Extension (`extensions/cloudforge/`); zero Rust backend or canonical protocol changes.

---

## Architecture & Module Ownership

1. **Pure TFLint parser & combined lint severity model (`extensions/cloudforge/src/lint/tflintScan.ts`):**
   - Zero `vscode` imports — directly unit-tested with `node --test`.
   - `tflintArgs()`: `['--format=json', '--no-color']`.
   - `MAX_TFLINT_FINDINGS = 500`.
   - `parseTflintReport(value)`:
     - Validates TFLint JSON `{ issues?: [...], errors?: [...] }`.
     - Sanitizes relative file paths (`sanitizeRelativeLintFile`: normalizes `\` → `/`, strips `./`, rejects empty, absolute `/`, drive letters `C:`, `..`, control chars).
     - Maps `issues[]`: `rule.name` → `rule`, `rule.severity` (`error` | `warning` | `notice`) → `'error' | 'warning' | 'info'`, `rule.link` → optional `https://` URL, `message`, `range.filename`, `range.start.line`, `range.start.column`.
     - Maps top-level `errors[]` (HCL/config errors reported by TFLint): `severity: 'error'`, `rule: 'tflint.error'`, `message`, optional `range`.
     - Caps total findings at `MAX_TFLINT_FINDINGS` with `truncated: true`.
   - `summariseTflint(findings)` & `describeTflintSummary(summary)`.
   - **Combined architecture lint normalizer (`normalizeLintFindings`):**
     - Combines TFLint findings and existing `TrivyFinding[]` into uniform `ArchitectureLintFinding[]` with explicit `tool: 'tflint' | 'trivy'` and strictly approved severity mapping:
       - TFLint `'error'` + Trivy `'CRITICAL' | 'HIGH'` → `'error'`
       - TFLint `'warning'` + Trivy `'MEDIUM' | 'LOW'` → `'warning'`
       - TFLint `'info'` + Trivy `'UNKNOWN'` → `'info'`
     - Computes `{ errors, warnings, info, total }` and sorts errors before warnings before info, then by file/line.

2. **Injectable TFLint process runner (`extensions/cloudforge/src/lint/tflintRunner.ts`):**
   - Mirrors `templates/trivyRunner.ts` with `windowsHide: true`, injectable `SpawnLike`, `cwd: folder`, `MAX_STDOUT = 8_000_000`, 120s timeout, never throws.
   - Handles TFLint exit codes cleanly:
     - `0` or `2` (issues found) → parses stdout JSON (`ok` with `{ findings, truncated }`, or `failed` if stdout is unparseable).
     - `ENOENT` → `{ status: 'unavailable' }`.
     - Other non-zero exit / timeout → `{ status: 'failed', message }`.

3. **Extension commands, settings & Problems / Project error-dot wiring:**
   - `extensions/cloudforge/package.json` & `package.nls.json`:
     - Settings: `cloudforge.lint.tflint` (boolean, default `true`), `cloudforge.lint.trivy` (boolean, default `true`).
     - Commands:
       - `cloudforge.lintArchitecture`: `"Lint Architecture (TFLint & Trivy)"` (command palette + Project tree `1_actions@3` context menu for local readable architectures).
       - `cloudforge.clearLintFindings`: `"Clear Lint Findings"` (command palette).
   - `extensions/cloudforge/src/extension.ts`:
     - Dedicated `lintProblems = languages.createDiagnosticCollection('cloudforge-lint')`.
     - Tracks `lintDiagnosticsByArchId` separately from `graphDiagnosticsByArchId` so `getArchitectureDiagnostics(workspaceId, architectureId)` reports combined `errors` and `warnings` across graph + CLI validate + lint (updating Project panel red error-dot / amber warning markers via `architectureDiagnosticsChanged.fire()`!).
     - `lintArchitecture` command runs enabled tools (TFLint via `lintWithTflint`, Trivy via `scanWithTrivy`) under `window.withProgress` (cancellable/non-blocking), publishes findings to `lintProblems` with distinct sources (`CloudForge (TFLint)`, `CloudForge (Trivy)`), updates Project error-dot markers, and displays a concise summary notification (or informative missing-tool hint with official install links when unavailable — never auto-downloading or failing silently).

---

## TDD & Verification Plan

1. **RED:** Write `extensions/cloudforge/test/tflintScan.test.ts` testing `tflintArgs`, strict `parseTflintReport` (issues + errors + path traversal rejection + 500 cap + malformed drops), `summariseTflint`, `normalizeLintFindings` (approved Trivy `CRITICAL`/`HIGH` → `error`, `MEDIUM`/`LOW` → `warning`, `UNKNOWN` → `info` + TFLint mapping), and `lintWithTflint` (`0`, `2`, `ENOENT`, bad JSON, non-zero failure via fake child). Confirm RED.
2. **GREEN:** Implement `tflintScan.ts`, `tflintRunner.ts`, and wire commands/settings/Problems/error-dot aggregation.
3. **Full Fresh Verification:**
   - Extension `tsc -p extensions/cloudforge/tsconfig.json --noEmit` & `node extensions/cloudforge/esbuild.mts`
   - Full Extension unit tests (`CLOUDFORGE_REPO=Z:\CloudForge-Backend`, 43 files)
   - Studio `check`, `build:webview`, and full Studio unit tests (46 files)
   - `package.json` / `package.nls.json` JSON validation & `git diff --check`
4. **Handoff & Merge:** Update `HANDOFF.md`, commit, push, open PR, and merge into `origin/main`.
