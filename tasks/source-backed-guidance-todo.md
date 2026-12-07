# Tasks: Source-Backed Next-Step Guidance (M6 T17), Project Error Dots & Errors/Warnings Separation

- [x] **T1:** Record approval in `spec/SPEC-source-backed-guidance.md` and write plan + task list.
- [x] **T2 (RED):** Create `extensions/cloudforge/studio/src/nextStepGuidance.test.ts` and `extensions/cloudforge/test/architectureStatus.test.ts`; run both to confirm RED.
- [x] **T3 (GREEN — Studio Guidance):** Implement pure `nextStepGuidance.ts`, register `src/nextStepGuidance.test.ts` in `studio/package.json`, create `NextStepGuidanceCard.tsx`, and wire into `IssuesPanel.tsx`, `ResourceWorkspace.tsx`, `VisualTopbar.tsx`, `App.tsx` (with clear Errors vs. Warnings tab pills & filter tabs), and `editor-refinement.css`.
- [x] **T4 (GREEN — Project Error Dots):** Implement `describeArchitectureMarker` in `src/project/model.ts`, wire diagnostics into `GraphHost` / `ProjectsViewProvider` / `extension.ts`, update `sidePanel.ts` & `sidePanel/model.ts` (red error dot + separated error/warning styling), and add tests in `test/sidePanel.test.ts`.
- [x] **T5:** Run full fresh verification (Studio 45-file tests + `check` + `build:webview`, Extension 42-file tests + `tsc` + `esbuild.mts`, `git diff --check`).
- [x] **T6:** Update `docs/cloudforge/terraform-workspace/GATE-A-DECISIONS.md` and `HANDOFF.md`, commit, push `fXrazor/m6-t17-next-step-guidance`, open PR, and merge into `origin/main`.
