# Task Checklist: Hybrid Search & Standalone Learning Studio

Linked plan: [learning-and-search-plan.md](learning-and-search-plan.md)

## Module 1: `hybrid-search`
- [x] **Task 1.1:** Sliding-window `direction_long` in `service/meaning/src/lib.rs`
  - Acceptance: Prompts up to ~256 tokens pool overlapping 64-token windows cleanly; short prompts match `direction()`; 150-word tail-concept test passes.
  - Verify: `cargo test -p cloudforge-meaning`
  - Files: `service/meaning/src/lib.rs`
- [x] **Task 1.2:** Create `service/src/knowledge/normalize.rs` (typo tolerance, 60+ cloud shorthands, RRF, `AmbiguityHint`)
  - Acceptance: `"add a vm and ni in the sma eresouce group"` and `"vnet perring"`, `"kv"`, `"appgw"`, `"udr"`, `"acr"`, `"tgw"`, `"alb"`, `"sg"`, `"pe"` expand accurately; valid Terraform addresses, CIDRs, and VM SKUs are untouched.
  - Verify: `cargo test --lib -j 2 knowledge::normalize::`
  - Files: `service/src/knowledge/normalize.rs`, `service/src/knowledge/mod.rs`
- [x] **Task 1.3:** Wire `normalize.rs` + `direction_long` + ambiguity hints into `recall.rs`, `catalogue/mod.rs`, `project_index/search.rs`, and update `docs/cloudforge/extending-our-agents.md`
  - Acceptance: Golden typo + shorthand + long-prompt Recall@3 >= 95%; `"add a database on azure"` flags `ambiguous: true`; existing search/recall/index tests stay green.
  - Verify: `cargo test --lib -j 2 knowledge::` and `cargo test --lib -j 2 project_index::`
  - Files: `service/src/knowledge/recall.rs`, `service/src/knowledge/catalogue/mod.rs`, `service/src/project_index/search.rs`, `docs/cloudforge/extending-our-agents.md`

### Checkpoint 1
- [x] `cloudforge-meaning`, `knowledge::`, `project_index::`, and `rustfmt --edition 2024 --check` pass.

## Module 2: `learning-db`
- [x] **Task 2.1:** Add SQLite (`rusqlite` + `FTS5` + vector search) in `service/src/study/db.rs`
  - Acceptance: `learning.db` (WAL, `foreign_keys = ON`, `questions_fts`, vector embeddings, exhibits, mastery, sessions, scenarios) + isolated `keys.db` pass CRUD, concurrency, hybrid RRF search, and answer-key isolation tests.
  - Verify: `cargo test --lib -j 2 study::db::`
  - Files: `service/Cargo.toml`, `service/src/study/db.rs`, `service/src/study/mod.rs`
- [x] **Task 2.2:** Legacy JSON migration (`migrate.rs`) and full `store.rs` / `mod.rs` cutover
  - Acceptance: Existing `banks/` + `progress.json` migrate losslessly on first open with `.migrated` backup; `searchQuestions` + `saveScenario`/`listScenarios`/`getScenario`/`deleteScenario` RPCs work; no built-in quiz banks seeded.
  - Verify: `cargo test --lib -j 2 study::` and `cargo test --test study -j 2`
  - Files: `service/src/study/migrate.rs`, `service/src/study/store.rs`, `service/src/study/mod.rs`

### Checkpoint 2
- [x] All Rust `study::` unit and integration tests pass; `rustfmt --check` clean.

## Module 3: `pdf-ingestion`
- [x] **Task 3.1:** Pure-Rust PDF extraction + `hayro` selective rasterizer (`pdf.rs`) + Windows native OCR (`ocr.rs`)
  - Acceptance: Compiles with zero C++ DLLs inside sandboxed child process; extracts multi-column text, tables, and page classification; scanned pages invoke `Windows.Media.Ocr` offline cleanly.
  - Verify: `cargo test --lib -j 2 study::pdf::`
  - Files: `service/Cargo.toml`, `service/src/study/pdf.rs`, `service/src/study/ocr.rs`, `service/src/study/mod.rs`
- [x] **Task 3.2:** Parser/import upgrade (`parse.rs`, `import.rs`) + Desktop opt-in Tier 3 Vision rescue (`studyImportRescue.ts`)
  - Acceptance: Multi-column tables, shared case studies, and exhibit images link cleanly; opt-in Vision rescue validates JSON strictly, extracts `exhibitFacts`, and respects cancellation.
  - Verify: `cargo test --lib -j 2 study::parse::` and `node --experimental-strip-types --test test\studyImportRescue.test.ts`
  - Files: `service/src/study/parse.rs`, `service/src/study/import.rs`, `extensions/cloudforge/src/learning/studyImportRescue.ts`, `extensions/cloudforge/test/studyImportRescue.test.ts`

### Checkpoint 3
- [x] PDF, OCR, parser, and Tier 3 rescue tests pass across Rust and Desktop.

## Module 4: `learning-workbench`
- [x] **Task 4.1:** Add Learning Activity Bar container, icons (`learning-mark.svg`, `learning-mark-purple.svg`), and commands
  - Acceptance: Square monochrome Activity Bar icon + `#8B5CF6` tab icon pass `editorTabIcons.test.ts`; commands registered cleanly in `package.json` & `package.nls.json`.
  - Verify: `node --experimental-strip-types --test test\editorTabIcons.test.ts`
  - Files: `extensions/cloudforge/resources/learning/learning-mark.svg`, `extensions/cloudforge/resources/learning/learning-mark-purple.svg`, `extensions/cloudforge/package.json`, `extensions/cloudforge/package.nls.json`, `extensions/cloudforge/test/editorTabIcons.test.ts`
- [x] **Task 4.2:** Build `src/learningWorkbench/` Dashboard, Sidebar, Flow, and Question views
  - Acceptance: Full-screen Learning Dashboard supports live hybrid search (`searchQuestions`), PDF import + Tier 3 Vision rescue, "Generate questions from my own uploaded PDF/notes", practice/exam sessions, and universal "Build Scenario" button; zero built-in/old quiz banks.
  - Verify: `node --experimental-strip-types --test test\learningWorkbench.test.ts`
  - Files: `extensions/cloudforge/src/learningWorkbench/*.ts`, `extensions/cloudforge/test/learningWorkbench.test.ts`
- [x] **Task 4.3:** Remove Quiz tab from AI Studio (`aiStudio.ts`, `aiStudioView.ts`), delete `src/learning/studyLab.ts`, wire `LearningWorkbench` in `extension.ts`
  - Acceptance: AI Studio has no `Quiz` tab or switcher bar; pasting an exam question in Chat offers one-click "Open in Learning Studio"; all existing AI Studio tests pass.
  - Verify: `node --experimental-strip-types --test test\aiStudio.test.ts test\learningWorkbench.test.ts` and `tsc --noEmit`
  - Files: `extensions/cloudforge/src/aiStudio/aiStudio.ts`, `extensions/cloudforge/src/aiStudio/aiStudioView.ts`, `extensions/cloudforge/src/extension.ts`, delete `extensions/cloudforge/src/learning/studyLab.ts`

### Checkpoint 4
- [x] Desktop `tsc --noEmit`, `esbuild.mts`, `editorTabIcons.test.ts`, `learningWorkbench.test.ts`, and `aiStudio.test.ts` all pass.

## Module 5: `scenario-builder`
- [x] **Task 5.1:** Backend isolated scenario sandbox & HCL verification (`service/src/study/scenario.rs`)
  - Acceptance: Materializes strictly under `<data>/learning/scenarios/<id>/`, validates `beforeFiles`/`afterFiles` deterministically, supports Before/After switching and deletion without touching production workspaces.
  - Verify: `cargo test --lib -j 2 study::scenario::`
  - Files: `service/src/study/scenario.rs`, `service/src/study/mod.rs`
- [x] **Task 5.2:** Desktop isolated Scenario Builder pipeline (`scenarioBuilder.ts`) + Walkthrough companion (`scenarioWalkthroughView.ts`)
  - Acceptance: Works on any cloud question (Azure VNet peering, AWS VPC, GCP IAM, etc.); spoiler-gates `After` & verdicts until revealed; switches Before ↔ After on the live Studio Canvas in-place; caches in `learning.db`.
  - Verify: `node --experimental-strip-types --test test\scenarioBuilder.test.ts`
  - Files: `extensions/cloudforge/src/learningWorkbench/scenarioBuilder.ts`, `extensions/cloudforge/src/learningWorkbench/scenarioWalkthroughView.ts`, `extensions/cloudforge/test/scenarioBuilder.test.ts`
- [x] **Task 5.3:** Wire Scenario Builder into Learning Dashboard & Question View; full end-to-end verification + `HANDOFF.md` + Draft PRs
  - Acceptance: Every question in Learning Studio can build/reopen its linked sandbox scenario; full Desktop + Studio + Rust suites green; Draft PRs updated/pushed (not merged, no installer).
  - Verify: Full Desktop tests, full Studio tests, Desktop + Studio `tsc`, `esbuild`, Rust `cargo test --lib -j 2`, `rustfmt --check`
  - Files: `extensions/cloudforge/src/learningWorkbench/learningWorkbench.ts`, `HANDOFF.md` (both repos)
