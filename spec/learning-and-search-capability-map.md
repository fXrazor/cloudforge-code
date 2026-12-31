# Capability Map: Hybrid Search & Standalone Learning Studio

Approved by Dale on 31 December 2026.

## Architectural Decisions Locked In

1. **Search & RAG split by workload:**
   - Static bundled cloud knowledge (~5,000 provider types, templates, reviewed modules, and CloudForge capabilities) stays in-process in Rust using the bundled `all-MiniLM-L6-v2` engine (`cloudforge-meaning`), upgraded with typo correction, unified cloud shorthands, multi-chunk query embedding, module/capability vectors, and ambiguity scoring.
   - Dynamic, growing user data (Learning Studio question banks, PDF passages, exhibit metadata, sessions, mastery progress, linked scenarios) moves into a dedicated embedded SQLite database (`learning.db` via `rusqlite` + `FTS5` + `sqlite-vec`).
2. **100% Pure-Rust PDF pipeline:** `pdf_oxide` / `pdf-inspector` + `hayro` CPU rasterizer + native Windows `Windows.Media.Ocr` offline fallback + opt-in connected Vision LLM rescue for portal exhibit screenshots and flagged low-confidence questions (zero C++ PDFium DLL).
3. **Dedicated Learning Activity Bar & Workbench:** Learning Studio moves out of AI Studio / Agents into its own Activity Bar container (`Learning`) and full-screen Workbench Dashboard tab. Built-in/old quiz banks and the hardcoded 3-rule lab stub are removed; **"Generate questions from my own uploaded PDF/notes"** is kept alongside importing/pasting question banks and building interactive scenarios.
4. **Universal Question → Interactive Canvas Scenario Builder:** Isolated from production Terraform chat, turns *any* imported or pasted cloud exam question into a dedicated sandbox CloudForge architecture with visual "Under the Hood" annotations and a Before / Try-Change / Reveal-Answer walkthrough.

## Module Map

| Module id | Repository | Responsibility | Depends on | Spec |
| --- | --- | --- | --- | --- |
| `hybrid-search` | `cloudforge-backend` | Typo-tolerant fuzzy matching, unified cloud shorthand dictionary, multi-chunk `all-MiniLM-L6-v2` embeddings, reviewed-module & capability vectors, ambiguity scoring, and update-sync rebuild scripts across `recall`, `catalogue`, and `project_index` | — | [SPEC-hybrid-search.md](SPEC-hybrid-search.md) |
| `learning-db` | `cloudforge-backend` | Dedicated embedded SQLite database (`learning.db` via `rusqlite` + `FTS5` + `sqlite-vec`) storing user question banks, isolated answer keys, exhibits, sessions, mastery progress, and linked scenarios, with automatic one-time migration from legacy JSON banks | `hybrid-search` | [SPEC-learning-db.md](SPEC-learning-db.md) |
| `pdf-ingestion` | `cloudforge-backend`, `cloudforge-code` | 100% pure-Rust 3-tier PDF & question-bank parser (`pdf_oxide`/`pdf-inspector` + `hayro` rasterizer in sandboxed child process, Windows native OCR fallback, opt-in Vision LLM exhibit & low-confidence rescue) feeding `learning-db` | `learning-db` | [SPEC-pdf-ingestion.md](SPEC-pdf-ingestion.md) |
| `learning-workbench` | `cloudforge-code` | New **Learning** Activity Bar container & full-screen Learning Dashboard editor tab (violet `#8B5CF6` tab mark, square monochrome sidebar icon); moves/refactors question banks, PDF import review, practice/exam sessions, and "generate from my uploaded PDF/notes" out of AI Studio; removes the Quiz tab from AI Studio and strips old built-in quiz banks | `learning-db`, `pdf-ingestion` | [SPEC-learning-workbench.md](SPEC-learning-workbench.md) |
| `scenario-builder` | `cloudforge-backend`, `cloudforge-code` | Universal **Question → Interactive Canvas Scenario** engine isolated from production chat: builds a dedicated sandbox CloudForge architecture for *any* cloud exam question with validated Terraform, "Under the Hood" canvas annotations, Before / Try-Change / Reveal-Answer walkthrough, and per-option explanations | `hybrid-search`, `learning-workbench` | [SPEC-scenario-builder.md](SPEC-scenario-builder.md) |

## Build Order

```text
hybrid-search ──→ learning-db ──→ pdf-ingestion ──→ learning-workbench ──→ scenario-builder
```

*(Once `learning-db` locks its JSON-RPC contract, `pdf-ingestion` and the `learning-workbench` shell can be developed in parallel in separate worktrees.)*
