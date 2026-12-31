# Spec: Dedicated Learning Studio Database (`learning-db`) — V1

## Objective

Replace Learning Studio's flat JSON file storage (`bank.json`, `keys.json`, `progress.json`, coarse `study.lock`) with a dedicated, embedded, crash-safe SQLite database (`learning.db`) featuring full-text search (`FTS5`) and vector similarity search (`sqlite-vec` using CloudForge's bundled `all-MiniLM-L6-v2` embeddings).

Today, every read/write of a bank rewrites an entire JSON file up to 48 MB under a single global lock, there is no full-text or semantic search across imported exam banks, and there is no relational link between an imported question, its exhibits, mastery history, and generated interactive canvas scenarios.

**Users:** Learners importing large multi-hundred-page exam banks (e.g., AZ-104, AWS SAA, CKA), filtering/searching questions by concept or weakness, and launching/revisiting interactive scenarios built from questions.

## Tech Stack

- **Database Engine:** Embedded SQLite via `rusqlite` (`features = ["bundled", "modern_sqlite"]`, MIT) in `E:\CloudForge-Backend\service`.
- **Vector Extension:** `sqlite-vec` (`0.1.x`, MIT/Apache-2.0) statically linked via `sqlite3_auto_extension` + `zerocopy` (`0.8.x`, MIT/Apache-2.0) for zero-copy `f32` slices.
- **Embeddings:** Reuses `cloudforge-meaning::direction_long` (384-dim `f32` vectors from `hybrid-search`).
- **Full-Text Search:** Built-in SQLite `FTS5` (bundled with `rusqlite`, supporting BM25 + unicode61 + trigram/prefix matching).
- **Concurrency:** SQLite WAL mode (`PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;`) — safely supports multiple CloudForge windows without coarse file locks.

## Commands

Run from `E:\CloudForge-Backend\service`:

```powershell
# Format check
rustfmt --edition 2024 --check src\study\db.rs src\study\migrate.rs src\study\store.rs src\study\mod.rs

# Unit & migration tests (isolated temp directory via ScopedDataDir)
cargo test --lib -j 2 study:: -- --test-threads=1
cargo test --test study -j 2 -- --test-threads=1
```

## Project Structure

```text
<LOCALAPPDATA>\CloudForge\service\learning\
  learning.db                      → Primary SQLite database (WAL mode): banks, questions, exhibits, sessions, mastery, scenarios, FTS5, vec0
  keys.db                          → Separate SQLite database (or restricted table with strict API guard — see Security Rule below) storing answer keys so keys NEVER leak into search results or unrevealed responses
  figures\<bank_id>\<file>         → Extracted/rendered exhibit images (WebP/JPEG/PNG) referenced by relative filename only

service/src/study/
  db.rs                            → NEW: SQLite connection lifecycle, schema migrations (PRAGMA user_version), CRUD, FTS5 + sqlite-vec hybrid RRF search, scenario linkage
  migrate.rs                       → NEW: One-time idempotent migration from legacy `study/banks/<id>/{bank.json, keys.json}` and `progress.json` into `learning.db` + `keys.db` (non-destructive backup rename)
  store.rs                         → Thin adapter / replacement routing all existing `study` RPC operations through `db.rs`
  mod.rs                           → Extend `study::Request` with `SearchQuestions`, `ListScenarios`, `SaveScenario`, `DeleteScenario`, `MigrateLegacy`, and drop legacy built-in bank seeding
```

## Code Style & Interface Contracts

### Schema (`learning.db`, `user_version = 1`)

```sql
CREATE TABLE banks (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    certification TEXT,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL,
    documents_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE questions (
    rowid         INTEGER PRIMARY KEY AUTOINCREMENT,
    id            TEXT NOT NULL UNIQUE,
    bank_id       TEXT NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
    fingerprint   TEXT NOT NULL,
    number_label  TEXT,
    page_number   INTEGER,
    kind          TEXT NOT NULL,
    domain        TEXT,
    case_study    TEXT,
    body_json     TEXT NOT NULL,       -- structured blocks, tables, options, items, problems, figures
    search_text   TEXT NOT NULL,       -- plain text + exhibit extracted text (NEVER includes answer key!)
    confidence    TEXT NOT NULL,       -- high | medium | low
    source_origin TEXT NOT NULL,       -- imported_pdf | imported_text | pasted | generated_from_notes
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
);

CREATE VIRTUAL TABLE questions_fts USING fts5(
    search_text,
    domain,
    case_study,
    content='questions',
    content_rowid='rowid',
    tokenize='unicode61 remove_diacritics 2'
);

CREATE VIRTUAL TABLE questions_vec USING vec0(
    question_rowid INTEGER PRIMARY KEY,
    embedding      float[384] distance_metric=cosine
);

CREATE TABLE exhibits (
    id            TEXT PRIMARY KEY,
    bank_id       TEXT NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
    question_id   TEXT REFERENCES questions(id) ON DELETE CASCADE,
    page_number   INTEGER NOT NULL,
    file_name     TEXT NOT NULL,       -- relative safe filename under figures/<bank_id>/
    ocr_text      TEXT,
    vision_json   TEXT,                -- optional structured topology extracted by Vision LLM
    created_at    TEXT NOT NULL
);

CREATE TABLE mastery (
    question_id   TEXT PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
    seen          INTEGER NOT NULL DEFAULT 0,
    right_count   INTEGER NOT NULL DEFAULT 0,
    helped        INTEGER NOT NULL DEFAULT 0,
    streak        INTEGER NOT NULL DEFAULT 0,
    last_right    INTEGER NOT NULL DEFAULT 0,
    last_at       TEXT,
    due_at        TEXT,                -- spaced-repetition next review timestamp
    first_right   INTEGER,             -- NULL | 0 | 1
    flagged       INTEGER NOT NULL DEFAULT 0,
    bookmarked    INTEGER NOT NULL DEFAULT 0,
    note          TEXT NOT NULL DEFAULT ''
);

CREATE TABLE sessions (
    id            TEXT PRIMARY KEY,
    title         TEXT NOT NULL,
    mode          TEXT NOT NULL,       -- guided | practice | exam
    bank_ids_json TEXT NOT NULL,
    state_json    TEXT NOT NULL,
    started_at    TEXT NOT NULL,
    finished_at   TEXT
);

CREATE TABLE scenarios (
    id                TEXT PRIMARY KEY,
    question_id       TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    title             TEXT NOT NULL,
    provider          TEXT NOT NULL,
    architecture_path TEXT,            -- path to sandbox architecture folder if materialized
    before_files_json TEXT NOT NULL,   -- validated Terraform files for the question state
    after_files_json  TEXT,            -- optional validated Terraform files showing the fix/answer state
    layout_json       TEXT NOT NULL,   -- canvas positions, frames, "Under the Hood" annotation notes & arrows
    walkthrough_json  TEXT NOT NULL,   -- per-option explanations & interactive "what happens" steps
    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL
);
```

### Answer-Key Isolation (`keys.db`)
- Answer keys (`question_id`, `answer_json`, `explanation`, `evidence_json`, `status`) live in a **separate** SQLite file `keys.db` alongside `learning.db` (preserving CloudForge's existing invariant that keys never enter `search_text`, FTS5, embeddings, or unrevealed exam payloads).

### New `study` JSON-RPC Operations (preserving existing operations)
- `searchQuestions`: `{ op: "searchQuestions", query, bankId?, certification?, domain?, onlyWeak?, onlyBookmarked?, hasScenario?, limit? }` → runs `hybrid-search` normalization → FTS5 BM25 + `questions_vec` KNN → RRF fusion → returns ranked questions with snippet highlights (never keys!).
- `saveScenario` / `listScenarios` / `getScenario` / `deleteScenario`: CRUD for generated scenarios linked to `question_id`.

## Testing Strategy

- **Schema & CRUD tests:** Create banks, insert/update/delete questions, cascade-delete exhibits/mastery/scenarios, verify `PRAGMA foreign_keys` and WAL concurrency across two simultaneous connections.
- **Hybrid search tests:** Insert 200+ sample questions across Azure/AWS/GCP, verify typo query (`"vnet perring ip adress space"`) and conceptual query (`"connect two virtual networks without transitivity"`) both rank the VNet peering question #1 in `< 15 ms`.
- **Answer-key isolation tests:** Verify searching for text that appears *only* in an answer key or explanation returns 0 hits, and `searchQuestions` / `questions` / active exam `session` never return key data.
- **Legacy migration tests:** Seed a temp directory with legacy `banks/<id>/bank.json`, `keys.json`, `figures/`, and `progress.json`; open `learning.db` twice and confirm idempotent 100% lossless migration with backup preserved.

## Boundaries

- **Always:**
  - Open SQLite with `WAL`, `foreign_keys = ON`, `busy_timeout = 5000`, and schema `user_version` migrations.
  - Keep answer keys strictly isolated in `keys.db` until practice answer, guided reveal, or exam finish.
  - Validate relative figure filenames (reject `..`, drive letters, absolute paths).
- **Ask first:**
  - Breaking changes to existing `study` JSON-RPC response shapes consumed by desktop tests.
  - Adding any additional SQLite extension beyond `FTS5` and `sqlite-vec`.
- **Never:**
  - Store user Terraform secrets or cloud credentials in `learning.db`.
  - Delete legacy JSON bank files without keeping a verified `.migrated` backup first.
  - Seed pointless built-in/hardcoded quiz banks into `learning.db`.

## Success Criteria

1. `learning.db` + `keys.db` compile cleanly on Windows x64 with `rusqlite` bundled + `sqlite-vec` (zero external DLL installs).
2. Existing JSON question banks migrate automatically on first launch with zero data loss (questions, keys, figures, notes, streaks).
3. Hybrid FTS5 + `sqlite-vec` search over 2,000 imported questions completes in `< 20 ms` and finds conceptual + typo queries accurately.
4. Answer keys never leak into `questions_fts`, `questions_vec`, or unrevealed sessions.
5. `scenarios` table cleanly persists and reloads full Before/After Terraform + canvas layout + walkthrough linked to any question.

## Out of Scope (Deferred)

- **V2:** Cloud sync or multi-device backup of `learning.db` (keep strictly local on-device in V1; export/import as a single `.cflearning` archive can be V2).
- **V2:** Full SM-2/FSRS adaptive scheduling algorithm tuning (V1 stores `due_at`, `streak`, and `helped` cleanly so FSRS can plug in later without schema migration).

## Open Questions

None — ready for approval.
