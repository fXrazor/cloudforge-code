# Specification: Source-Backed Next-Step Guidance (M6 T17)

**Status:** Approved by user on 3 December 2026 (both recommendations accepted, plus user additions: visual error-dot markers next to architectures in Project panels & Project Status, and clear Errors vs. Warnings separation across Studio topbar, Inspector Issues tab, and `IssuesPanel`)  
**Scope:** Desktop Studio (`extensions/cloudforge/studio/`) + Desktop Extension Project/Status views (`extensions/cloudforge/src/{project,sidePanel,extension.ts}`); zero Rust backend, canonical protocol, network, or AI calls.  
**Closes:** Milestone M6 **T17** (*Surface source-backed next-step guidance*).  
**Depends on:** Approved Gate A decisions ([GATE-A-DECISIONS.md](../docs/cloudforge/terraform-workspace/GATE-A-DECISIONS.md)), Guidance module draft ([guidance.md](../docs/cloudforge/terraform-workspace/specifications/guidance.md)), M3 Live Buffer Projection ([SPEC-live-buffer-projection.md](SPEC-live-buffer-projection.md)), and M4/M6 Guarded Change Review ([SPEC-guarded-change-review.md](SPEC-guarded-change-review.md)).

---

## 1. Problem Statement & User Outcome

Users inspecting an architecture in CloudForge Studio can see raw diagnostics, readiness reports, conflict banners, and live-buffer status across multiple surfaces — but there is no single, deterministic, evidence-backed explanation answering: *"What is the most useful safe next step right now, what exact evidence supports it, what does it NOT establish, and which existing Studio/editor surface handles it?"*

**Desired outcome:** Add a pure, deterministic, secret-free **Source-Backed Next-Step Guidance engine** (`nextStepGuidance.ts`) surfaced contextually inside two existing Studio surfaces (zero permanent assistant rail, preserving the canvas-first design rule):
1. **`IssuesPanel` (Architecture-level "Next step" card):** Always grounded in the current workspace's real evidence (conflicts, invalid/dirty unsaved buffers, stale disk revision, local/validation/CLI errors, lockfile/mirror/scaffold readiness, or unsaved Studio draft changes).
2. **`ResourceWorkspace` Checks tab (Resource-level "Next step" card):** Grounded in the selected resource's exact source file, schema provenance (`live` vs. `bundled` vs. `unavailable`), local findings, and preserved unsupported HCL (`terraformExtras`), pointing to the right authoring choice (form field, `T11` structured expression builder, or optional raw Terraform editor).

---

## 2. Evidence & Language Contract

Every guidance card MUST expose four explicit, structured fields:
1. **Recommendation (`title` + `why`):** One concise, actionable next step — never auto-executing any engine command, download, or write.
2. **Evidence provenance (`evidenceClass` + `sourceIdentity` + `freshness`):**
   - `evidenceClass`: strictly one of `'source-fact' | 'schema-fact' | 'local-check' | 'engine-result' | 'unavailable'`.
   - `sourceIdentity`: exact disk `sourceRevision` (short 8-hex), `ephemeralSnapshotKey` / dirty file(s), or schema provider version.
   - `freshness`: strictly one of `'current' | 'provisional-buffer' | 'stale' | 'unavailable'` (rendered with text badges, never color alone).
3. **Explicit boundary (`doesNotEstablish`):** What this guidance does *not* prove (e.g., local checks do not validate Terraform or cloud provider APIs; a live unsaved buffer is not persisted disk source; no plan/apply occurred).
4. **Optional user-chosen navigation action (`action`):** Routes only to an existing read-only/contextual Studio or editor surface (`'review-conflicts'`, `'refresh-source'`, `'open-source'`, `'reveal-issue'`, `'open-save-review'`, `'focus-parameters'`, `'focus-code'`), or `undefined` when no safe single action applies (never mutating code or launching Terraform automatically).

---

## 3. Deterministic Priority Rules (No Success-Shaped Fallbacks)

### Architecture-level (`evaluateArchitectureGuidance`)
Evaluated in strict priority order:
1. **Unresolved same-field conflicts (`pendingConflicts.length > 0`)** → `'source-fact'`, `'stale'` · *"Review N unresolved source conflict(s) before saving."* Action: **Review conflicts**.
2. **Invalid unsaved editor buffer (`liveProjection.status === 'invalid-stale'`)** → `'source-fact'`, `'stale'` · Names invalid file(s) & document version(s); explains canvas retained last-valid projection and diagnostics apply to unsaved text. Action: **Refresh from disk** (or fix/save in editor).
3. **Stale disk drift (`liveProjection.status === 'stale'`)** → `'source-fact'`, `'stale'` · Explains disk files changed while projecting unsaved buffers. Action: **Refresh from disk**.
4. **Live unsaved editor buffers (`liveProjection.status === 'live' | 'partial'`)** → `'source-fact'`, `'provisional-buffer'` · Explains canvas reflects unsaved editor text (`dirtyFiles`), disk is unchanged, and Studio saves to those files remain blocked until saved/reverted in the editor.
5. **Active errors in diagnostics (origin-aware: `cli` > `validation` > `local`)** → uses exact origin (`'engine-result'` or `'local-check'`) and flags `'stale'` if `isStaleDiagnostic` is true. Action: **Reveal first finding** (or **Open source** if location is non-stale).
6. **Unsaved Studio draft changes (`canvasDirty && pendingConflicts.length === 0`)** → `'source-fact'`, `'current'` · *"Review and save Studio draft changes through guarded preview."* Action: **Review & save changes**.
7. **Workspace readiness / missing scaffold or unlocked dependencies** (when `exportAuditReport?.reproducible === false` or `dependencyReport?.lockState === 'absent' | 'invalid'`) → `'source-fact'`, `'current'` (or `'stale'` if report revision differs from disk revision).
8. **Unavailable / no workspace snapshot (`!diskSourceRevision` in hosted mode, or `liveProjection.status === 'unavailable'`)** → `'unavailable'`, `'unavailable'` · Explicitly states source evidence is unavailable (never a success-shaped "Everything looks great!" fallback).
9. **Clean baseline (hosted with disk `sourceRevision`, zero errors/conflicts/dirty buffers)** → `'local-check'` (or `'engine-result'` if non-stale `engineReport?.valid`), clearly stating *"No blocking findings in current checks"* AND explicitly noting what has not run (*"Cloud API validation, remote state checks, and apply have not run."*).

### Resource-level (`evaluateResourceGuidance`)
Evaluated in strict priority order for the selected resource:
1. **Conflict on this resource** → `'source-fact'`, `'stale'` · Action: **Review conflicts**.
2. **Invalid or dirty buffer affecting `resourceSourceFile(resource)`** → `'source-fact'`, `'stale'` or `'provisional-buffer'`.
3. **Diagnostic error/warning on this resource** → `'local-check'` / `'engine-result'` · Action: **Focus field** (or **Open source**).
4. **Preserved unsupported HCL (`hasTerraformExtras`) or schema unavailable (`!liveSchema && !bundledDef`)** → `'schema-fact'` / `'unavailable'` · Explains that unsupported raw constructs are preserved untouched and offers optional **Open Terraform pane** / **Open source**, without forcing code-only authoring for supported fields.
5. **Clean resource with verified schema** → `'schema-fact'`, `'current'` · Names exact schema source (pinned provider schema version vs. bundled catalogue) and explicit boundary (*"Schema metadata only — Terraform and cloud provider validation have not run."*).

### Secret Safety & Performance
- Never include raw setting values, variable defaults, or secret strings in guidance copy (`isSensitiveConflictField` / `isSensitiveProperty` guard; guidance refers only to field paths, resource labels, filenames, revisions, and non-sensitive diagnostic metadata).
- Pure synchronous computation memoized only when `IssuesPanel` or `ResourceWorkspace` is visible (`useMemo`). Zero network calls, zero AI calls, zero side effects.

---

## 4. Acceptance Criteria (Testable)

1. Every guidance result includes `evidenceClass`, `freshness`, `sourceIdentity`, `title`, `why`, and `doesNotEstablish`.
2. Conflict, invalid-stale buffer, stale disk drift, and live unsaved buffer states each produce distinct guidance with accurate freshness (`'stale'` vs. `'provisional-buffer'`) and never claim the workspace is saved or validated.
3. Unavailable evidence (`!diskSourceRevision` or `liveProjection.status === 'unavailable'`) produces `evidenceClass: 'unavailable'` and `freshness: 'unavailable'` — never a success-shaped recommendation.
4. Stale `cli` or `validation` findings (mismatched `sourceRevision`) produce `freshness: 'stale'` and explicitly tell the user the evidence predates the current disk revision.
5. Local-check guidance explicitly states that Terraform and cloud provider validation have not run.
6. Resource-level guidance distinguishes pinned live schema vs. bundled catalogue vs. unavailable schema, and explicitly explains preserved unsupported HCL (`terraformExtras`) without claiming unsupported expressions round-trip through forms.
7. Zero secret values appear in any guidance output even when a resource has sensitive fields or sensitive diagnostics.
8. Navigating via a guidance action never mutates source files, never runs Terraform/OpenTofu, and preserves the Studio draft.

---

## 5. Open Decisions for User Approval

1. **Placement inside existing Studio surfaces:** Place the contextual **Next step** card at the top of `IssuesPanel` (architecture-level) and inside `ResourceWorkspace`'s **Checks** tab (resource-level) *(recommended — zero new permanent chrome, strictly canvas-first)*, or also add a collapsed disclosure inside `ArchitectureOverview`?
2. **Next slice after M6 `T17`:** Proceed immediately to **M6 `T19`–`T21`** (Backend `T19` secret-safe variable provenance metadata + Studio `T20` runtime-specific variable provenance & `T21` metadata-only source-declared outputs)? *(Recommended: yes — closes M6 completely before M7 integrated verification.)*
