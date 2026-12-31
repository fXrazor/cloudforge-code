# Implementation Plan: Hybrid Search & Standalone Learning Studio

Source specs:
- [spec/learning-and-search-capability-map.md](../spec/learning-and-search-capability-map.md)
- [spec/SPEC-hybrid-search.md](../spec/SPEC-hybrid-search.md)
- [spec/SPEC-learning-db.md](../spec/SPEC-learning-db.md)
- [spec/SPEC-pdf-ingestion.md](../spec/SPEC-pdf-ingestion.md)
- [spec/SPEC-learning-workbench.md](../spec/SPEC-learning-workbench.md)
- [spec/SPEC-scenario-builder.md](../spec/SPEC-scenario-builder.md)

## Overview

We are executing a 5-module, bottom-up vertical build across `cloudforge-backend` (Rust service) and `cloudforge-code` (VS Code desktop extension):
1. **`hybrid-search` (Rust):** Upgrade in-process `all-MiniLM-L6-v2` retrieval with multi-chunk embedding (`direction_long`), Damerau-Levenshtein typo tolerance, unified 60+ cloud shorthand expansion, RRF scoring, and ambiguity hints across `recall`, `catalogue`, and `project_index` (zero conflicts with Codex PR #87 `modules.rs`).
2. **`learning-db` (Rust):** Add embedded SQLite (`rusqlite` bundled + `FTS5` + `sqlite-vec` + `zerocopy`) storing user question banks, isolated `keys.db`, exhibits, sessions, mastery, and linked scenarios, with idempotent lossless migration from legacy JSON banks and hybrid FTS5 + vector question search (`searchQuestions`).
3. **`pdf-ingestion` (Rust + Desktop):** Upgrade the sandboxed PDF child process to 100% pure-Rust extraction (`pdf_oxide` / `pdf-inspector` + `hayro` selective rasterizer) + offline Windows native `Windows.Media.Ocr` for scanned pages + opt-in Vision LLM rescue (`studyImportRescue.ts`) for portal exhibits and flagged questions, keeping "Generate questions from my own uploaded PDF/notes".
4. **`learning-workbench` (Desktop):** Add a dedicated **Learning** Activity Bar container (`cloudforge-learning`), monochrome square sidebar mark (`learning-mark.svg`), violet `#8B5CF6` editor tab mark (`learning-mark-purple.svg`), full-screen **Learning Dashboard** editor tab, and compact sidebar; remove the `Quiz` tab from `cloudforge.aiStudio`, remove old built-in quiz banks and `studyLab.ts`.
5. **`scenario-builder` (Rust + Desktop):** Build the universal isolated **Question → Interactive Canvas Scenario** engine: materialize validated sandbox Terraform under `<data>/learning/scenarios/<id>/`, generate non-overlapping "Under the Hood" canvas annotations, render a side-by-side spoiler-gated **Before ↔ After** walkthrough companion, and persist/reopen scenarios instantaneously via `learning.db`.

## Architecture Decisions

- **No external vector DB daemon:** Static bundled cloud knowledge (~5,000 items) stays in-process AVX2 Rust (`< 1 ms`); dynamic user Learning Studio data moves to embedded single-file SQLite (`learning.db` + `keys.db`) with `FTS5` + `sqlite-vec`.
- **100% Pure-Rust PDF stack:** Zero C++ PDFium DLLs and zero GPL/AGPL binaries; untrusted PDFs remain inside the existing Windows Job Object memory-limited child process (`PDF_FLAG`).
- **Strict key & production isolation:** Answer keys stay isolated in `keys.db` (never indexed in FTS5 or vectors, never sent to unrevealed exam payloads); generated learning scenarios materialize exclusively in `<data>/learning/scenarios/<id>/` and never touch the user's open production Terraform workspace.
- **Zero conflict with open PRs:** Do not modify `service/src/knowledge/catalogue/modules.rs`, `modules.json.gz`, or `library.bin` unnecessarily so Codex PR #87 merges cleanly; `modules::search` automatically inherits upgraded `direction_long` + normalized queries from its caller.

## Task List

### Module 1: `hybrid-search` (Backend — `E:\CFStage\backend-live-canvas-fix`)
- [ ] **Task 1.1:** Add sliding-window multi-chunk `direction_long` to `cloudforge-meaning` (`service/meaning/src/lib.rs`) + unit tests verifying 150+ word prompts don't drop tail concepts.
- [ ] **Task 1.2:** Create `service/src/knowledge/normalize.rs` (60+ unified cloud shorthands, vocabulary-backed Damerau-Levenshtein typo corrector preserving Terraform types/CIDRs/SKUs, RRF helper, `AmbiguityHint`) + comprehensive unit tests.
- [ ] **Task 1.3:** Wire `normalize.rs` + `direction_long` + ambiguity hints into `knowledge/recall.rs`, `knowledge/catalogue/mod.rs`, `project_index/search.rs`, and `docs/cloudforge/extending-our-agents.md` + regression tests.

### Checkpoint 1 (`hybrid-search`)
- [ ] `cargo test -p cloudforge-meaning` + `cargo test --lib -j 2 knowledge::` + `cargo test --lib -j 2 project_index::` + `rustfmt --edition 2024 --check` all pass.

### Module 2: `learning-db` (Backend — `E:\CFStage\backend-live-canvas-fix`)
- [ ] **Task 2.1:** Add `rusqlite` (`bundled`), `sqlite-vec`, and `zerocopy` to `service/Cargo.toml`; create `service/src/study/db.rs` (`learning.db` + `keys.db`, WAL mode, `questions_fts` FTS5, `questions_vec` vec0, exhibits, mastery, sessions, scenarios, hybrid RRF `search_questions`).
- [ ] **Task 2.2:** Create `service/src/study/migrate.rs` (idempotent lossless migration from legacy JSON `banks/` + `progress.json` with `.migrated` backup) and rewire `service/src/study/store.rs` + `service/src/study/mod.rs` (`searchQuestions`, `saveScenario`, `listScenarios`, `getScenario`, `deleteScenario`, drop legacy built-in bank seeding).

### Checkpoint 2 (`learning-db`)
- [ ] `cargo test --lib -j 2 study::` + `cargo test --test study -j 2` + `rustfmt --edition 2024 --check` all pass (answer-key isolation, migration, hybrid search latency verified).

### Module 3: `pdf-ingestion` (Backend + Desktop)
- [ ] **Task 3.1:** Upgrade `service/src/study/pdf.rs` to pure-Rust layout/table extraction (`pdf_oxide` + `hayro` selective rasterizer) and add `service/src/study/ocr.rs` (`Windows.Media.Ocr` offline fallback for scanned pages inside the sandboxed child process).
- [ ] **Task 3.2:** Upgrade `service/src/study/parse.rs` + `import.rs` for multi-column tables, page classification metadata, exhibit crops, and `applyRescuePatch`; add Desktop `extensions/cloudforge/src/learning/studyImportRescue.ts` (opt-in Tier 3 Vision LLM exhibit & flagged-question rescue).

### Checkpoint 3 (`pdf-ingestion`)
- [ ] Rust `study::pdf::` + `study::parse::` + Desktop `studyImportRescue.test.ts` + `tsc --noEmit` all pass.

### Module 4: `learning-workbench` (Desktop — `E:\Orca\CloudForge-Code\wrasse`)
- [ ] **Task 4.1:** Add square cropped `resources/learning/learning-mark.svg` and `#8B5CF6` `resources/learning/learning-mark-purple.svg`; register `cloudforge-learning` Activity Bar container, sidebar view, and commands in `package.json` + `package.nls.json`; update `test/editorTabIcons.test.ts`.
- [ ] **Task 4.2:** Build `src/learningWorkbench/` (`learningWorkbench.ts`, `learningFlow.ts`, `learningDashboardView.ts`, `learningQuestionView.ts`, `learningSidebarView.ts`) reusing/refactoring proven bank/import/session/notes-generation logic, wired to `searchQuestions` and Tier 3 Vision rescue, with zero built-in/old quiz banks.
- [ ] **Task 4.3:** Remove the `Quiz` tab and `Chat | Quiz` switcher from `aiStudio.ts` / `aiStudioView.ts` (keeping a clean one-click "Open in Learning Studio" redirect when an exam question is pasted in Chat); delete obsolete `src/learning/studyLab.ts`; wire `LearningWorkbench` in `extension.ts`.

### Checkpoint 4 (`learning-workbench`)
- [ ] `tsc --noEmit` (Desktop + Studio), `editorTabIcons.test.ts`, `learningWorkbench.test.ts`, `aiStudio.test.ts`, `studyFlow.test.ts`, and `node esbuild.mts` all pass.

### Module 5: `scenario-builder` (Backend + Desktop)
- [ ] **Task 5.1:** Add `service/src/study/scenario.rs` (isolated `<data>/learning/scenarios/<id>/` sandbox materialization, deterministic HCL validation via `design::review` / `live::build`, Before/After state switching, cleanup) + RPC wiring in `study/mod.rs`.
- [ ] **Task 5.2:** Build `src/learningWorkbench/scenarioBuilder.ts` (isolated 3-stage Extract → Synthesize & Verify → Annotate & Layout pipeline grounded by `hybrid-search` + `exhibitFacts`) and `scenarioWalkthroughView.ts` (spoiler-gated Before ↔ After switcher, "Under the Hood" trace, per-option breakdown, click-to-highlight on Studio Canvas).
- [ ] **Task 5.3:** Wire "Build Interactive Scenario" / "Open Linked Scenario" into `learningWorkbench.ts` + `learningQuestionView.ts`, add `test/scenarioBuilder.test.ts`, and verify instant reload from `learning.db`.

### Checkpoint 5 (Final Verification & Draft PRs)
- [ ] Full Desktop `test\*.test.ts`, full Studio `src\*.test.ts`, Desktop + Studio `tsc --noEmit`, `node esbuild.mts`, Rust `cargo test --lib -j 2`, and `rustfmt --edition 2024 --check` all pass.
- [ ] Update `HANDOFF.md` in both repos and push to Draft PRs (**do NOT merge, do NOT build an installer until Dale asks**).

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| `pdf_oxide` or `hayro` crate version/API mismatch on Rust 2024 / Windows MSVC | Med | Verify exact latest crates.io versions and compile-check immediately at start of Task 3.1; keep clean adapter boundary in `pdf.rs` so `pdf-inspector` can substitute if needed. |
| `sqlite-vec` static C build on Windows MSVC | Med | Verify `rusqlite` (`bundled`) + `sqlite-vec` compile in Task 2.1 immediately; if `sqlite-vec` C compilation hits an MSVC snag, fall back cleanly to SQLite BLOB float32 vectors + Rust AVX2 cosine scan inside `db.rs` (same SQL schema & `< 5 ms` speed at < 50k questions!). |
| Breaking existing `aiStudio.test.ts` or `study.test.ts` when moving Quiz out of AI Studio | Med | Update tests alongside Task 4.3, keep command redirects (`cloudforge.learning.open`), and run full Desktop suite before moving to Module 5. |
| Windows Rust pagefile limit (`os error 1455`) | Low | Always compile/test with `-j 2` and `-- --test-threads=1` for `ScopedDataDir` tests. |
