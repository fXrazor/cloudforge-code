# Tasks: Opt-In Local Architecture Linting with TFLint & Trivy

- [x] **T1:** Record approval in `spec/SPEC-optin-tflint-trivy-linting.md` and write plan + task list.
- [x] **T2 (RED):** Create `extensions/cloudforge/test/tflintScan.test.ts` covering parser, severity mapping (`TFLint` + `Trivy`), path traversal rejection, 500-finding cap, and injectable runner exit codes (`0`, `2`, `ENOENT`, failure); confirm RED.
- [x] **T3 (GREEN — Pure Lint Core):** Implement `extensions/cloudforge/src/lint/tflintScan.ts` and `extensions/cloudforge/src/lint/tflintRunner.ts`; run `tflintScan.test.ts` to confirm GREEN.
- [x] **T4 (Extension Wiring):** Register `cloudforge.lintArchitecture`, `cloudforge.clearLintFindings`, `cloudforge.lint.tflint`, and `cloudforge.lint.trivy` in `package.json` & `package.nls.json`; wire dedicated `cloudforge-lint` Problems collection and combined Project error-dot aggregation in `extension.ts`.
- [x] **T5:** Run fresh full verification (Extension 43 files + `tsc` + `esbuild`, Studio 47 files + `check` + `build:webview`, manifest JSON parse, `git diff --check`).
- [x] **T6:** Update `HANDOFF.md`, commit, push `fXrazor/optin-tflint-trivy-linting`, open PR, and merge into `origin/main`.
