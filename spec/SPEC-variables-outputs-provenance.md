# Specification: Secret-Safe Variable Provenance & Metadata-Only Source-Declared Outputs (M6 T19–T21)

**Status:** Approved by user on 3 December 2026 (both recommended options accepted: Backend `T19` first then Desktop Studio `T20`–`T21`; draft opt-in free TFLint + Trivy linting slice next after M6 closes)  
**Scope:** Cross-repo coordinated slice (Backend `T19` in separate `CloudForge-Backend` worktree + Desktop Studio `T20`–`T21` in `CloudForge-Code`, coordinated strictly via `docs/protocol/cloudforge-service-v1.md`).  
**Closes:** Milestone M6 **T19** (*Return variable source metadata with secret-safe classifications*), **T20** (*Display variable provenance and runtime-specific effective values*), and **T21** (*Show source-declared outputs as metadata, not runtime state*).  
**Depends on:** Approved Gate A decisions #7 & #8 ([GATE-A-DECISIONS.md](../docs/cloudforge/terraform-workspace/GATE-A-DECISIONS.md)), M2 Stage 14 (`projectEphemeralSnapshot`), M3 Live Buffer Projection ([SPEC-live-buffer-projection.md](SPEC-live-buffer-projection.md)), and M6 Guidance ([SPEC-source-backed-guidance.md](SPEC-source-backed-guidance.md)).

---

## 1. Problem Statement & Outcome

1. **Variable provenance gap (`T19`–`T20`):** Backend `readResourceValues` already extracts `variable` declarations (`name`, `file`, `type`, `description`, `sensitive`, redacted `default`), but omits `nullable` / `ephemeral` declaration flags and provides no metadata-only inventory of top-level `.tfvars` / `*.auto.tfvars` files present in the architecture directory. Meanwhile, Studio's `VariablePanel` renders every variable with a generic `"Architecture"` scope label and shows its default/draft value without distinguishing declared defaults from unknown runtime effective values, without showing source file provenance, and without explaining runtime-specific **Terraform** vs. **OpenTofu** precedence.
2. **Outputs metadata gap (`T21`):** `ResourceOutputs` is scoped only to a single selected resource inside `ResourceFields`, with no architecture-level metadata-only outputs view that keeps **Declared HCL outputs**, **Existing plan output changes**, and **Unavailable runtime/state outputs** strictly separated with explicit freshness and sensitivity boundaries.

**Desired outcome:**
- **Backend (`T19`):** Extend `readResourceValues` and Stage 14 `projectEphemeralSnapshot` additively (100% backwards-compatible) with `nullable` / `ephemeral` flags on `variables[]` and a bounded, **filename-only** `variableFiles[]` inventory (`redacted: true`, zero `.tfvars` contents read or returned).
- **Desktop Studio (`T20`–`T21`):** Surface source-file provenance, redacted sensitivity warnings, runtime-specific Terraform vs. OpenTofu precedence, and explicit *"Effective value: unknown"* state inside `VariablePanel`, plus a new metadata-only **Outputs** tab inside the existing Inspector category bar (`OutputsPanel.tsx`) and clarified provenance copy in `ResourceOutputs.tsx`.

---

## 2. Backend Contract (`T19` — `CloudForge-Backend`, Separate Worktree)

Additive, backwards-compatible extensions to `readResourceValues` (Stage 10E) and `projectEphemeralSnapshot.resourceValues` (Stage 14) in `docs/protocol/cloudforge-service-v1.md`:

1. **Variable declaration metadata (`variables[]`):**
   - Preserve existing `{ name, file, type?, description?, sensitive, default? }`.
   - Add optional booleans when explicitly declared in the HCL `variable` block:
     - `nullable?: boolean`
     - `ephemeral?: boolean`
   - Redaction invariant (unchanged & reinforced): when `sensitive == true || ephemeral == true || is_secret_name(name)`, `default` MUST be `{ "kind": "redacted" }` (never literal or expression text).
2. **Filename-only `.tfvars` inventory (`variableFiles[]`):**
   - Bounded (max 64 entries), lexically sorted list of top-level `.tfvars` / `.tfvars.json` files present in the architecture directory (and any open `.tfvars` metadata entries in `projectEphemeralSnapshot`):
     ```json
     {
       "file": "10-prod.auto.tfvars",
       "kind": "auto-tfvars" | "auto-tfvars-json" | "terraform-tfvars" | "terraform-tfvars-json" | "tfvars" | "tfvars-json",
       "autoLoaded": true,
       "redacted": true
     }
     ```
   - **Hard security boundary:** Backend NEVER reads, parses, logs, or returns `.tfvars` file contents in `readResourceValues` or `projectEphemeralSnapshot` — filename, auto-load classification, and `redacted: true` metadata only.
3. **Output declaration metadata (`outputs[]`):**
   - Preserve `{ name, file, value?, description?, sensitive }`; reinforce that when `sensitive == true || is_secret_name(name)`, literal `value` is omitted and Studio renders `[Redacted sensitive output]` rather than any value.

---

## 3. Desktop Studio Design (`T20` & `T21` — `CloudForge-Code`)

### A. Pure Provenance Model (`studio/src/variableProvenance.ts` + `variableProvenance.test.ts`)

1. **Runtime-specific precedence tables (`runtimeVariablePrecedence(engine)`):**
   - Keeps **Terraform** and **OpenTofu** strictly separate (never merged into one generic policy):
     - **Terraform:** `CLI -var / -var-file & HCP Terraform` → `*.auto.tfvars / *.auto.tfvars.json (lexical)` → `terraform.tfvars.json` → `terraform.tfvars` → `TF_VAR_* env vars` → `variable block default`.
     - **OpenTofu:** `CLI -var / -var-file (later flags win)` → `*.auto.tfvars / *.auto.tfvars.json (lexical)` → `terraform.tfvars.json` → `terraform.tfvars` → `TF_VAR_* env vars` → `variable block default` (with explicit note that OpenTofu map/object values override earlier tiers rather than deep-merging, and OpenTofu supports `.tofu`/`.tofu.json`).
     - **Unknown runtime:** explicitly labels runtime unknown and displays both documented orders without guessing.
2. **Variable provenance rows (`buildVariableProvenance`):**
   - Combines `architecture.variables`, `fileVariables` (from `readResourceValues` / `projectEphemeralSnapshot`), `variableFiles` (disk metadata), `liveProjection` (unsaved `.tf`/`.tfvars` buffer state), and `dependencyReport?.engine`.
   - Classifies each variable's **declaration origin** (`source-declared` with `file` + short `sourceRevision` / `provisional-buffer` vs. `studio-draft-only` vs. `referenced-undeclared`), **default status** (`defaulted` / `required` / `redacted-default` / `expression-default`), and **effective runtime status** (`unknown` — listing unobserved higher-priority sources such as `TF_VAR_*`, CLI `-var`, and observed `.tfvars` files, plus any unsaved `.tfvars` candidate buffers labeled *"unsaved candidate — not applied"*).
   - Never reveals sensitive or `ephemeral` default values; includes explicit copy: *"Marking a variable sensitive hides UI/CLI display only; it does not remove values from Terraform state or plan files."*
3. **Metadata-only outputs summary (`buildOutputsProvenance`):**
   - Produces three strictly separated sections:
     1. **`declared` (Source-declared HCL outputs):** name, `file`, `description`, `sensitive` flag, expression preview (redacted to `[Redacted sensitive expression]` when `sensitive` or secret-named), `origin` (`source-declared` vs. `studio-draft-only`), freshness (`current` / `provisional-buffer` / `stale`), and explicit boundary: *"Declared HCL expression — not an evaluated runtime output."*
     2. **`planChanges` (Existing sanitized plan output changes):** mapped from `enginePlanReport.outputChanges` only when present, showing output name, actions (`create`/`update`/`delete`/`no-op`), `sensitive` badge, `sourceRevision`, `stale` flag, and explicit boundary: *"Read-only speculative plan preview — not applied; input completeness unverified."*
     3. **`runtimeState` (State / runtime outputs boundary):** explicitly reports status `'unavailable'` (*"Runtime output values are unavailable in Studio — no apply or remote state read has run. Local state output names, when present on disk, are shown read-only in Project Status."*), never presenting missing or remote state as empty or deployed.

### B. Contextual Studio UI (Canvas-First — Zero New Persistent Chrome)

1. **`VariablePanel.tsx` (`T20`):**
   - Per-variable provenance badge showing declaration source (`variables.tf`, `Studio draft`, or `Undeclared var.*`), `required` / `defaulted` / `sensitive` / `ephemeral` / `non-nullable` chips, and explicit `Effective: unknown` hint.
   - Collapsible **Input sources & precedence** `<details>` disclosure at the top of `VariablePanel`: shows detected runtime (`OpenTofu` / `Terraform` / `Runtime unknown`), documented precedence order, observed disk `.tfvars` filenames (metadata-only, redacted), any unsaved `.tfvars` buffer candidates, and the non-persistence warning about `sensitive`.
   - Zero saved variable profiles (deferred to V2 per Gate A #7).
2. **`OutputsPanel.tsx` + Inspector category tab (`T21`):**
   - Adds an **Outputs** icon button (`LogOut` / `Outputs`) right beside **Resources** and **Variables** inside the existing `.inspector-categories` rail in `App.tsx` (zero extra panels or topbar bloat).
   - Renders the three strictly separated metadata-only sections (`Declared HCL outputs`, `Plan preview output changes`, and `Runtime & state outputs`) with clear provenance, freshness, and redaction labels.
   - Adds a concise metadata-only provenance line in `ResourceOutputs.tsx` reinforcing that declared outputs are HCL expressions, not evaluated runtime values.

---

## 4. Acceptance Criteria (Testable)

1. **Backend `T19`:** Unit + integration tests prove `readResourceValues` and `projectEphemeralSnapshot` emit `nullable`/`ephemeral` flags and lexically sorted, filename-only `variableFiles[]` with `redacted: true` and ZERO `.tfvars` values or sensitive/ephemeral defaults in responses.
2. **Runtime precedence separation (`T20`):** `runtimeVariablePrecedence('terraform')` and `runtimeVariablePrecedence('opentofu')` return distinct, runtime-accurate sequences and notes; unknown runtime refuses to guess one for the other.
3. **Conservative effective-value semantics (`T20`):** Even when a variable has a declared default or Studio draft value, effective runtime value remains `'unknown'` whenever higher-priority sources (`TF_VAR_*`, CLI flags, `.tfvars`, remote workspace) are unobserved; unsaved `.tfvars` buffers are labeled candidate-only, never active winners.
4. **Secret-safe redaction (`T19`–`T21`):** Sensitive/ephemeral variables and sensitive outputs never emit literal secrets into provenance models, UI summaries, or tests.
5. **Outputs category separation (`T21`):** Declared HCL outputs, existing plan output changes, and unavailable runtime/state outputs are rendered in three separate labeled sections; declared expressions are never labeled as runtime/deployed values; stale plan output changes are flagged stale when `plan.sourceRevision !== diskSourceRevision`.
6. **Backwards compatibility:** Desktop Studio handles older Backend responses that omit `variableFiles`, `nullable`, or `ephemeral` gracefully without errors.

---

## 5. Open Decisions for User Approval

1. **Cross-repo execution order:** Implement **Backend `T19` first** (small additive change in `E:\Orca\CloudForge-Backend\gate-b-ephemeral-snapshot` + protocol/fixtures + PR merge to `cloudforge-backend:main`), then immediately implement **Desktop Studio `T20`–`T21`** (in `E:\Orca\CloudForge-Code\swordtail` + PR merge to `cloudforge-code:main`) *(recommended — keeps protocol and Desktop 100% aligned)*, or Desktop-only `T20`–`T21` first?
2. **After M6 `T19`–`T21` closes Milestone M6:** Would you like to proceed next to the **opt-in TFLint + Trivy architecture linting slice** (free, local, non-blocking, error/warning separated), or jump straight into **M7 integrated verification**? *(Recommended: opt-in TFLint runner slice right after M6, then M7 integrated verification.)*
