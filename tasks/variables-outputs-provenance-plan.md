# Implementation Plan: Secret-Safe Variable Provenance & Metadata-Only Source-Declared Outputs (M6 T19–T21)

**Approved Specification:** [SPEC-variables-outputs-provenance.md](../spec/SPEC-variables-outputs-provenance.md)  
**Cross-Repo Sequence (Approved):**
1. **Backend `T19`** (`E:\Orca\CloudForge-Backend\gate-b-ephemeral-snapshot`, branch `fXrazor/m6-t19-variable-provenance` off `origin/main` `be2e5ee`) → verify (`cargo test --locked`, `cargo clippy --locked --all-targets -- -D warnings`, `cargo fmt --check`, `node docs/protocol/fixtures/check-fixtures.mjs`, `git diff --check`) → PR & merge into `cloudforge-backend:main`.
2. **Desktop Studio `T20`–`T21`** (`E:\Orca\CloudForge-Code\swordtail`, branch `fXrazor/m6-t19-t21-variables-outputs` off `origin/main` `fe3fcf8aa69e`) → verify (Studio full tests + `check` + `build:webview`, Extension full tests + `tsc` + `esbuild.mts`, `git diff --check`) → PR & merge into `cloudforge-code:main`.

---

## Phase A: Backend `T19` (`CloudForge-Backend`)

1. **Variable declaration & `.tfvars` metadata (`service/src/resource_values.rs`):**
   - Extract optional `nullable?: bool` and `ephemeral?: bool` literal flags on HCL `variable` blocks.
   - Redact `default` to `{ "kind": "redacted" }` whenever `sensitive || ephemeral || is_secret_name(var_name)`.
   - Add pure `classify_variable_file(file)` and `variable_files_metadata(names)` classifying `.tfvars`/`.tfvars.json`/`*.auto.tfvars`/`*.auto.tfvars.json`/`terraform.tfvars`/`terraform.tfvars.json` with `autoLoaded: bool` and `redacted: true` (lexically sorted, deduplicated, bounded to 64, ZERO file content access).
   - Add `read_values_with_variable_files(files, variable_file_names)` (and emit `"variableFiles": []` from `read_values`).
2. **Guarded directory filename listing (`service/src/workspace.rs`):**
   - Add `pub(crate) fn list_variable_file_names(root: &Directory) -> Vec<String>` inspecting only non-hidden, non-reparse regular top-level `.tfvars`/`.tfvars.json` filenames (never opening or reading `.tfvars` bytes).
   - Populate `EphemeralBaseline.disk_variable_files` in `open_architecture_for_ephemeral_snapshot`.
3. **RPC wiring (`service/src/main.rs`, `service/src/ephemeral_snapshot.rs`):**
   - Wire `list_variable_file_names(&target.directory)` into `readResourceValues`.
   - Merge `baseline.disk_variable_files` + top-level `.tfvars` paths from `request.buffers` into `projectEphemeralSnapshot`'s `resourceValues.variableFiles`.
4. **Canonical protocol, fixtures & tests:**
   - Update `docs/protocol/cloudforge-service-v1.md` (Stages 10E & 14) and Stage 14 fixture (`docs/protocol/fixtures/stage14/project-ephemeral-snapshot-valid.json` + `check-fixtures.mjs`).
   - Add unit tests in `service/src/resource_values.rs` and integration tests in `service/tests/stage14_ephemeral_snapshot.rs` proving:
     - `nullable` and `ephemeral` extraction,
     - `ephemeral = true` and `sensitive = true` defaults strictly redacted,
     - `variableFiles` filename-only classification & lexical order with ZERO `.tfvars` secret contents in `readResourceValues` or `projectEphemeralSnapshot`.

---

## Phase B: Desktop Studio `T20`–`T21` (`CloudForge-Code`)

1. **Adapter parsing (`extensions/cloudforge/studio/src/resourceValues.ts`):**
   - Extend `FileVariable` with optional `nullable?: boolean` and `ephemeral?: boolean`.
   - Add `FileVariableSource` (`file`, `kind`, `autoLoaded`, `redacted: true`) and parse `variableFiles` backwards-compatibly in `parseResourceValues`.
2. **Pure Provenance Model (`extensions/cloudforge/studio/src/variableProvenance.ts` + `variableProvenance.test.ts`):**
   - `runtimeVariablePrecedence(engine)` returning separate Terraform vs. OpenTofu documented precedence sequences and notes (and explicit dual/unknown note when runtime is unknown).
   - `buildVariableProvenance(...)` producing per-variable provenance rows (`source-declared` / `studio-draft-only` / `referenced-undeclared`, `required` / `defaulted` / `redacted-default` / `expression-default`, `effectiveStatus: 'unknown'`, observed disk `.tfvars` files, unsaved `.tfvars` candidate buffers, sensitive non-persistence warning).
   - `buildOutputsProvenance(...)` producing strictly separated `declared`, `planChanges`, and `runtimeState: { status: 'unavailable', ... }` sections with sensitive redaction (`[Redacted sensitive expression]`) and revision staleness.
3. **Contextual Studio UI:**
   - `VariablePanel.tsx`: show per-variable declaration file & provenance badges (`variables.tf` / `Studio draft`, `Required` / `Defaulted`, `Sensitive`, `Ephemeral`, `Non-nullable`, `Effective: unknown`), plus a collapsible **Input sources & precedence** `<details>` section showing runtime-specific precedence, observed `.tfvars` filenames (never values), and sensitive non-persistence note.
   - `OutputsPanel.tsx`: metadata-only outputs view with the three strictly separated sections (`Declared HCL outputs`, `Existing plan output changes`, `Runtime & state outputs unavailable`).
   - `ResourceOutputs.tsx`: explicit metadata-only provenance line reinforcing that declared outputs are HCL expressions, not evaluated runtime outputs.
   - `App.tsx`: store `fileVariables`, `fileOutputs`, and `variableFiles` from `parseResourceValues` (both disk `resourceValues` and `liveProjection`), add **Outputs** button next to Resources/Variables in `.inspector-categories`, and pass provenance into `VariablePanel` and `OutputsPanel`.
   - `editor-refinement.css` & `studio/package.json` (`src/variableProvenance.test.ts`).
