# Tasks: Guarded Change Review with Source Provenance & Preserved Unsupported HCL (M4 T12 + M6 T22)

- [x] **T1:** Record approval in `spec/SPEC-guarded-change-review.md` and write plan + task list (`tasks/guarded-change-review-plan.md`, `tasks/guarded-change-review-todo.md`).
- [x] **T2 (RED):** Create `extensions/cloudforge/studio/src/changeReview.test.ts` covering structured expression attribution, preserved unsupported HCL, sensitive redaction, stale preview blocking, dirty/invalid target buffer blocking, conflict blocking, and origin-separated diagnostics; run test to confirm RED.
- [x] **T3 (GREEN):** Implement pure `extensions/cloudforge/studio/src/changeReview.ts` and register `src/changeReview.test.ts` in `extensions/cloudforge/studio/package.json`; run `changeReview.test.ts` to confirm GREEN.
- [x] **T4:** Create `extensions/cloudforge/studio/src/ChangeReviewProvenance.tsx` and wire it into `DraftSaveDialog.tsx`, `SaveAllDialog.tsx`, `App.tsx`, and `editor-refinement.css` (including collapsed raw HCL disclosure with sensitive-field warning when `hasSensitiveChanges` is true).
- [x] **T5:** Run fresh full verification (Studio 44-file tests + `check` + `build:webview`, Extension 41-file tests + `tsc` + `esbuild.mts`, `git diff --check`).
- [x] **T6:** Update `docs/cloudforge/terraform-workspace/GATE-A-DECISIONS.md` and `HANDOFF.md`, commit, push `fXrazor/m4-t12-m6-change-review`, open PR, and merge into `origin/main`.
