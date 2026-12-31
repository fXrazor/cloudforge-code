# Spec: 100% Pure-Rust 3-Tier PDF & Exam Bank Ingestion (`pdf-ingestion`) — V1

## Objective

Upgrade CloudForge's PDF and question-bank ingestion pipeline so real-world cloud certification PDFs (multi-column layouts, complex tables, scanned pages, and Azure Portal / AWS Console exhibit screenshots) parse cleanly and accurately with **100% pure-Rust PDF handling** (zero C++ PDFium DLL), native Windows offline OCR, and opt-in Vision LLM rescue for exhibits and flagged questions.

Today's [service/src/study/pdf.rs](file:///E:/CFStage/backend-live-canvas-fix/service/src/study/pdf.rs) relies on `pdf-extract 0.12`, which struggles with multi-column reading order, table grids, scanned image-only pages, and leaves extracted exhibit JPEGs completely unread.

**Users:** Learners importing exam PDFs, study guides, Markdown/text notes, CSV/JSON banks, or pasting raw questions into Learning Studio.

## Tech Stack

- **Tier 1 — Pure-Rust Layout Extraction & Page Rendering (sandboxed child process):**
  - `pdf_oxide` (`0.3.x`, MIT OR Apache-2.0) — OR `pdf-inspector` (MIT) if evaluation during implementation confirms superior multi-column exam table fidelity — for position-aware multi-column text, Markdown/table extraction, and embedded image extraction (replacing `pdf-extract 0.12`).
  - `hayro` (`hayro` + `hayro-syntax` + `hayro-interpret`, MIT OR Apache-2.0, `forbid(unsafe_code)`) — pure-Rust CPU rasterizer to render exhibit/scanned PDF pages to PNG/WebP bitmaps when OCR or Vision LLM inspection is needed.
- **Tier 2 — Native Windows Offline OCR (zero extra binaries, zero cloud cost):**
  - Windows 10/11 built-in `Windows.Media.Ocr` WinRT API (via the `windows` crate with minimal features `Media_Ocr`, `Graphics_Imaging`, `Storage_Streams` under `#[cfg(target_os = "windows")]`), triggered automatically only on pages where Tier 1 extracts `< 25` characters (scanned / image-only pages).
- **Tier 3 — Opt-In Connected Vision LLM Rescue (Desktop orchestrator → user's chosen vision model):**
  - Triggered **only** on user click ("Enhance exhibits & fix flagged questions with AI") or explicit opt-in toggle during import review.
  - Sends rendered exhibit images (portal screenshots of VNet address spaces, peering settings, NSG tables, route tables) and/or flagged low-confidence page crops to the user's configured vision-capable model (OpenRouter, OpenAI, Anthropic, Google, or local Ollama vision model like Qwen2.5-VL) with a strict JSON schema.
  - **Untrusted-input safety:** Extracted PDF text and exhibit JSON are always treated as data (`asData`), validated strictly against `Question` / `Answer` schemas, and shown in the import review UI before saving to `learning-db`.

## Commands

Run from `E:\CloudForge-Backend\service`:

```powershell
# Format check
rustfmt --edition 2024 --check src\study\pdf.rs src\study\ocr.rs src\study\parse.rs src\study\import.rs

# PDF + OCR + parser tests (including child-process sandbox & malformed PDF tests)
cargo test --lib -j 2 study::pdf:: -- --test-threads=1
cargo test --lib -j 2 study::parse:: -- --test-threads=1
cargo test --test study -j 2 -- --test-threads=1
```

Run from `E:\Orca\CloudForge-Code\wrasse\extensions\cloudforge`:

```powershell
node --experimental-strip-types --test test\study.test.ts test\studyImportRescue.test.ts
..\..\node_modules\.bin\tsc.cmd -p tsconfig.json --noEmit
```

## Project Structure

```text
# cloudforge-backend
service/src/study/
  pdf.rs                           → Upgraded child-process PDF reader using pure-Rust layout extractor + `hayro` selective page rasterization (still bounded by Windows Job Object memory limit, MAX_PAGES = 2_000, MAX_BYTES = 200 MB)
  ocr.rs                           → NEW: Windows `Windows.Media.Ocr` helper (and no-op graceful fallback on non-Windows) for scanned pages + text-in-exhibit pre-extraction
  parse.rs                         → Upgraded deterministic question splitter handling multi-column reading order, Markdown tables from Tier 1, hotspot/dropdown patterns, shared Case Study inheritance, and exhibit-to-question linking
  import.rs                        → Streams page progress (`pages`, `ocrPages`, `exhibitCount`, `flaggedCount`), stores rendered exhibit crops in temp draft folder, exposes `importExhibitImage` & `applyRescuePatch` for Tier 3 review

# cloudforge-code
extensions/cloudforge/src/learning/
  studyImportRescue.ts             → NEW: Opt-in Tier 3 Vision LLM rescue client (batches only flagged questions + exhibit images with strict JSON schema validation, cancellation token, and progress updates)
  studyNotesWriter.ts              → Refactored from `studyFlow.ts`: keeps **"Generate questions from my own uploaded PDF/notes"** (uses extracted PDF passages from `importPassages` + double-check verification)
```

## Code Style & Interface Contracts

### Child-Process NDJSON Protocol (`pdf.rs` → `import.rs`)

```rust
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", tag = "type")]
pub enum Message {
    Pages { count: u32 },
    Page {
        number: u32,
        classification: PageKind, // Text | Mixed | Scanned | Empty
        lines: Vec<String>,
        tables: Vec<Table>,
        figures: Vec<ExhibitDraft>,
        used_ocr: bool,
    },
    Failed { reason: Failure },
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExhibitDraft {
    pub page: u32,
    pub file: Option<String>,     // saved WebP/JPEG/PNG exhibit or full-page render
    pub ocr_text: Option<String>, // offline Windows OCR text when available
    pub is_full_page: bool,
}
```

### Tier 3 Vision Rescue Contract (`studyImportRescue.ts`)

```ts
export interface ExhibitTopologyFact {
	readonly kind: 'vnet' | 'subnet' | 'peering' | 'nsg_rule' | 'route' | 'resource' | 'setting' | 'table_row';
	readonly name: string;
	readonly summary: string;
	readonly properties: Readonly<Record<string, string>>;
}

export interface RescuedQuestionPatch {
	readonly id: string;
	readonly question?: StudyQuestion;
	readonly exhibitSummary?: string;
	readonly exhibitFacts?: readonly ExhibitTopologyFact[];
	readonly confidence: 'high' | 'medium' | 'low';
}
```

Notice how `exhibitFacts` feeds directly into `learning-db`'s `exhibits.vision_json` AND into `scenario-builder` so that when Dale clicks **"Build interactive scenario"** on an exhibit-heavy AZ-104 question, the Scenario Builder already has the exact VNet CIDRs, peering flags, and NSG rows from the portal screenshot!

## Testing Strategy

- **Unit & Golden Fixture Tests (`service/src/study/`):**
  - Multi-column exam PDF fixture (2-column layout, verifying left column finishes before right column).
  - Table-heavy AZ-104 style fixture (resource group / VNet / address space / region table preserved as structured `Table` rows, never flattened into broken lines).
  - Scanned/image-only PDF fixture verifying `classification == PageKind::Scanned` and `hayro` rasterization → `ocr.rs` path executes cleanly inside the child process.
  - Malformed/encrypted/oversized PDF abuse tests verifying the child process fails gracefully without crashing or leaking memory in `cloudforge-service`.
  - Case-study + exhibit association test verifying shared case study blocks attach to every child question in that section.
- **Desktop Tests (`studyImportRescue.test.ts`):**
  - Strict JSON parser rejects malformed model output, strips prompt-injection text, never overwrites user-edited questions silently, and respects `CancellationToken`.

## Boundaries

- **Always:**
  - Parse untrusted PDFs inside the isolated, memory-limited child process (`PDF_FLAG`) with Windows Job Object caps.
  - Keep Tier 1 + Tier 2 100% offline, free, and automatic — never send PDF pages to any cloud/LLM without the user explicitly triggering Tier 3 Vision rescue or "Generate questions from my notes".
  - Preserve full user review before saving imported questions to `learning-db`.
- **Ask first:**
  - Switching between `pdf_oxide` and `pdf-inspector` if either fails compilation or benchmark checks on Windows MSVC.
  - Changing `MAX_PAGES` (2,000) or `MAX_BYTES` (200 MB) safety limits.
- **Never:**
  - Bundle GPL/AGPL PDF binaries (e.g. MuPDF / Ghostscript / Poppler) or C++ DLLs (Dale explicitly chose 100% Pure Rust).
  - Silently discard low-confidence questions without showing them in the import review queue.

## Success Criteria

1. 100% pure-Rust PDF extraction + `hayro` rasterization compiles cleanly on Windows x64 with zero external DLLs.
2. Multi-column and table-based cloud exam PDFs extract structured tables and reading-order questions with higher accuracy and fewer false low-confidence flags than `pdf-extract 0.12`.
3. Scanned/image-only pages automatically invoke Windows native `Windows.Media.Ocr` offline with zero API calls.
4. Opt-in Vision LLM rescue extracts structured `exhibitFacts` (e.g., VNet address spaces, peering states, NSG rules) from portal screenshots and fixes flagged hotspot/table questions before saving to `learning-db`.
5. **"Generate questions from my own uploaded PDF/notes"** works seamlessly on extracted PDF passages for non-question study guides/notes.

## Out of Scope (Deferred)

- **V2:** Batch folder auto-watch for PDFs (explicit file picker + drag-and-drop onto Learning Dashboard is V1).
- **V2:** Cross-platform macOS/Linux native OCR backends (`Vision.framework` / Tesseract) — V1 targets Windows 10/11 native OCR with graceful no-op elsewhere.

## Open Questions

None — ready for approval.
