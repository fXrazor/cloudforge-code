# Specification: Opt-In Local Architecture Linting with TFLint & Trivy

**Status:** Approved by user on 3 December 2026 (both recommendations accepted: Trivy `CRITICAL`/`HIGH` → Error and `MEDIUM`/`LOW` → Warning; strictly on-demand via command palette & Project tree context menu)  
**Scope:** Desktop Extension (`extensions/cloudforge/src/lint/`, `src/extension.ts`, `package.json`, `package.nls.json`, `test/`) + optional provenance display in existing Problems & Project error-dot markers; zero Rust backend or canonical protocol changes.  
**Depends on:** Existing advisory Trivy scanner ([trivyScan.ts](../extensions/cloudforge/src/templates/trivyScan.ts), [trivyRunner.ts](../extensions/cloudforge/src/templates/trivyRunner.ts)) and Project architecture error-dot markers ([model.ts](../extensions/cloudforge/src/project/model.ts)).

---

## 1. Problem Statement & Outcome

CloudForge's local catalogue checks and `terraform/tofu validate` verify syntax and basic schema structure, while the existing `trivyRunner.ts` only runs during template insertion. Users want an explicit, free, local way to verify that an architecture's HCL code is written cleanly and securely — catching provider-specific mistakes, deprecated syntax, unused declarations, and security misconfigurations — **without** bundling overlapping paid extensions, auto-installing binaries, or conflating lint warnings with blocking errors.

**Desired outcome:** Add an **opt-in, on-demand architecture linter** pairing **TFLint** (HCL/provider correctness) with the existing **Trivy** engine (security & misconfiguration scanning), strictly separated into **Errors** vs. **Warnings** in VS Code Problems and feeding into the Project panel red error-dot / amber warning indicators.

---

## 2. Architecture & Security Boundaries

1. **Zero automatic execution or downloads:**
   - Linting runs **only** when explicitly invoked by the user via command (`CloudForge: Lint Architecture (TFLint & Trivy)` — command palette + Project tree architecture context menu) — never on keystroke or background timers.
   - Neither `tflint` nor `trivy` is ever downloaded or installed automatically. When a binary is missing from `PATH`, the runner returns `{ status: 'unavailable' }` gracefully and shows a non-blocking hint with official docs (`https://github.com/terraform-linters/tflint` / `https://trivy.dev`).
2. **Pure, strictly validated TFLint parser + injectable runner (`extensions/cloudforge/src/lint/`):**
   - `tflintScan.ts` (zero `vscode` imports, 100% unit-testable):
     - `tflintArgs()`: `['--format=json', '--no-color']` (run with `cwd` = architecture folder, never shell-interpolating paths).
     - `parseTflintReport(value)`: strictly parses TFLint's JSON `{ issues: [...], errors: [...] }` schema, dropping malformed entries, capping at `MAX_TFLINT_FINDINGS = 500`, normalizing file paths (rejecting `..`, absolute paths, drive prefixes, and backslashes), and mapping severity strictly:
       - TFLint `error` + top-level `errors[]` → `severity: 'error'`
       - TFLint `warning` → `severity: 'warning'`
       - TFLint `notice` → `severity: 'info'`
     - `summariseTflint(findings)` + `describeTflintSummary(summary)`.
   - `tflintRunner.ts`:
     - `lintWithTflint(folder, spawn?, timeoutMs?)`: mirrors `trivyRunner.ts` (`windowsHide: true`, injectable `SpawnLike`, `MAX_STDOUT = 8_000_000`, 120s timeout, never throws).
     - Note: TFLint exits with code `2` when issues are found (`0` = clean, `2` = issues found, `1`/`3` = execution error) — runner handles exit codes `0` and `2` cleanly as valid JSON reports!
3. **Combined advisory architecture lint command (`cloudforge.lintArchitecture`):**
   - Runs enabled tools (controlled by settings `cloudforge.lint.tflint` default `true`, `cloudforge.lint.trivy` default `true`) read-only against the active (or selected) local architecture folder (`--format=json`, no writes, no cloud calls, no `terraform/tofu` execution).
   - **Severity separation:**
     - TFLint `error` / Trivy `CRITICAL` & `HIGH` → VS Code `DiagnosticSeverity.Error` (updates the architecture's red error-dot marker in CloudForge Project & Project Status!).
     - TFLint `warning` / Trivy `MEDIUM` & `LOW` → VS Code `DiagnosticSeverity.Warning` (amber warning marker when 0 errors).
     - TFLint `notice` / Trivy `UNKNOWN` → VS Code `DiagnosticSeverity.Information`.
   - Publishes findings into a dedicated `DiagnosticCollection` (`cloudforge-lint`) with explicit origin labels (`CloudForge (TFLint)` and `CloudForge (Trivy)`) so lint diagnostics never overwrite or get confused with `CloudForge` graph diagnostics or `CloudForge (OpenTofu/Terraform)` CLI validate results!
   - Updates `architectureDiagnosticsById` so Project panel error dots reflect the combined worst state across graph + CLI validate + lint diagnostics (cleared cleanly when switching architectures or via `CloudForge: Clear Lint Findings`).

---

## 3. Acceptance Criteria (Testable)

1. `parseTflintReport` strictly validates TFLint JSON (`issues` and `errors`), drops malformed/path-escaping entries, caps at 500 findings, and preserves exact `error` / `warning` / `info` severity separation.
2. `lintWithTflint` handles exit codes `0` (clean), `2` (issues found with valid JSON), `ENOENT` (`unavailable`), non-zero parse failure (`failed`), and timeout without throwing.
3. Combined severity mapper cleanly maps TFLint `error` and Trivy `CRITICAL`/`HIGH` to `error`, TFLint `warning` and Trivy `MEDIUM`/`LOW` to `warning`, and `notice`/`UNKNOWN` to `info`, keeping tool origin (`TFLint` vs. `Trivy`) explicit.
4. Running `cloudforge.lintArchitecture` when neither `tflint` nor `trivy` is installed succeeds gracefully with an informative non-blocking message naming the missing tools (zero error throw, zero silent success claim).
5. Lint diagnostics live in a separate `DiagnosticCollection` (`cloudforge-lint`) and feed into the Project panel red error-dot / amber warning counter without overwriting graph or CLI validate findings.

---

## 4. Open Decisions for User Approval

1. **Severity mapping for Trivy findings:** Map Trivy `CRITICAL` + `HIGH` → **Error** (triggers red dot in Project panels) and `MEDIUM` + `LOW` → **Warning** *(recommended — surfaces severe security flaws as errors without turning minor hygiene hints into red errors)*, OR keep **all** Trivy findings as Warnings and only TFLint `error`s as Errors?
2. **Trigger mode:** Keep linting strictly **on-demand** via `CloudForge: Lint Architecture` (command palette + Project tree context menu + optional button in `IssuesPanel`) *(recommended — zero unexpected background CPU/process spawns)*, or also offer an opt-in "lint on `.tf` save" setting (default `false`)?
