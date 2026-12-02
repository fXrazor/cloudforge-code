# Spec: Same-Field Source Conflict Detection & Resolution (M4 Studio) — V1

**Status:** Approved — user authorized Keep-Studio-pending-resolution and Review-conflicts-before-save V1 implementation on 2 December 2026.  
**Module ID:** `same-field-conflict-resolution` (Milestone M4: `T10`)  
**Parent Decision Record:** [GATE-A-DECISIONS.md](../docs/cloudforge/terraform-workspace/GATE-A-DECISIONS.md)  
**Repository Scope:** CloudForge Code OSS Studio only (`E:\Orca\CloudForge-Code\swordtail\extensions\cloudforge\studio`, zero Backend Rust or canonical protocol changes).

---

## Objective

Close the Gate A #4 conflict gap in Studio's three-way source rebase (`extensions/cloudforge/studio/src/historyRebase.ts`), where incoming Terraform source refreshes currently overwrite unsaved Studio edits silently whenever both surfaces modify the same resource field.

### User Outcome

When an external `.tf` change (via native VS Code save, git pull, or external tool) refreshes Studio while the user has unsaved edits in the single `Architecture` draft:
1. **Non-overlapping edits rebase seamlessly** into the single Studio `Architecture` and semantic undo history, preserving existing behavior.
2. **Same-field conflicts never silently overwrite either side:**
   - Studio detects every resource field where both Studio and incoming source diverged from the shared baseline (`studioValue !== baseValue && sourceValue !== baseValue && studioValue !== sourceValue`) across editable resource properties (`name`, `label`, `region`, `size`, `environment`, `parentId`, `visualParentId`) and nested `settings` / `fieldBindings` entries (following opaque Rust node ID shifts by canonical Terraform address).
   - During rebase, conflicted fields **preserve the Studio draft value** in the single `Architecture` while storing each conflict's incoming `sourceValue`, `baseValue`, `studioValue`, and `sourceRevision` in pending conflict presentation state (never creating a second persistent `Architecture`).
3. **Contextual, non-blocking conflict review & explicit resolution:**
   - Zero persistent chrome when there are no conflicts (per `AGENTS.md` canvas-first rule).
   - When one or more conflicts exist, a compact contextual banner appears (`N source conflict(s) to review` + **Review conflicts** button) without blocking canvas or editor navigation.
   - Opening **Review conflicts** displays a native accessible `<dialog>` listing each conflicted resource/field, `sourceRevision`, secret-redacted **Studio draft** vs. **Terraform source** values, per-item **Keep Studio** and **Use Source** actions, bulk **Keep all Studio** / **Use all Source**, and **Decide later** (cancels without mutating either side).
   - Choosing **Use Source** updates the field(s) in the single `Architecture` as **one undoable semantic action** (Ctrl+Z reverts cleanly).
   - Choosing **Keep Studio** keeps Studio's value and clears the conflict (next guarded Save still previews the diff against disk).
   - If a newer source refresh arrives while conflicts are pending, stale conflicts are updated or auto-cleared if incoming source now matches Studio, and older revisions can never overwrite newer ones.

---

## Tech Stack

- **UI / Model:** React 19.3, TypeScript 7.0 (`extensions/cloudforge/studio/tsconfig.json`), Lucide React icons, native HTML `<dialog>` + CSS custom properties (`styles.css`).
- **Runtime / Test Runner:** Node.js `v24.22.1` built-in `node:test` and `node:assert/strict` via `corepack pnpm --dir extensions/cloudforge/studio ...`.
- **Bundler:** `extensions/cloudforge/studio/build.ts` (`esbuild`).
- **Dependencies:** Zero new dependencies.

---

## Commands

All commands run from the worktree root (`E:\Orca\CloudForge-Code\swordtail`):

```powershell
# Typecheck Studio
corepack pnpm --dir extensions/cloudforge/studio check

# Run focused conflict & rebase tests
corepack pnpm --dir extensions/cloudforge/studio exec node --test src/historyRebase.test.ts src/sourceConflicts.test.ts

# Run full Studio unit test suite
corepack pnpm --dir extensions/cloudforge/studio test

# Build Studio preview & stage webview assets
corepack pnpm --dir extensions/cloudforge/studio build:webview

# Check diff hygiene
git diff --check
```

---

## Project Structure

```text
extensions/cloudforge/studio/
├── package.json                       → Register `src/sourceConflicts.test.ts` in the `test` script
├── src/
│   ├── sourceConflicts.ts             → Pure conflict detection, secret-safe value redaction, conflict-list reconciliation on newer refresh, and resolution patch builders (zero React/DOM imports)
│   ├── sourceConflicts.test.ts        → Focused TDD unit tests covering detection, ID-shift alignment, non-overlapping pass-through, secret redaction, Keep Studio / Use Source resolution, undoability, cancel no-op, and newer-refresh superseding
│   ├── historyRebase.ts               → Export shared `buildIdentityIdRemap` / `same` helpers and support conflict-preserving mode (`preserveConflicts`) on `rebaseSnapshot` / `rebaseHistory`
│   ├── historyRebase.test.ts          → Regression tests verifying existing non-overlapping rebase + opt-in conflict preservation
│   ├── model.ts                       → Optional `preserveConflicts` flag on `rebase` action + single-step undoable `resolveSourceConflicts` action (applying chosen source patches in one semantic history entry)
│   ├── SourceConflictDialog.tsx       → Accessible native `<dialog>` for reviewing and resolving pending conflicts (focus return on close, keyboard operable, redacted sensitive values)
│   ├── App.tsx                        → Detect conflicts on hosted refresh (`snapshot` and `resourceValues`), pass `preserveConflicts: true` on rebase, manage pending conflict state, render contextual banner when non-empty, and wire `SourceConflictDialog`
│   └── styles.css                     → Compact contextual conflict banner and accessible dialog styles using existing theme tokens
```

---

## Code Style

Follow existing Studio conventions:
- Pure model/conflict logic lives in `sourceConflicts.ts` with zero React/DOM imports, testable directly under `node --test`.
- Single `Architecture` model and single semantic undo history in `model.ts`; pending conflict list is transient presentation/reconciliation state in `App.tsx`, never a second editable `Architecture`.
- Native `<dialog>` with `showModal()`, `onCancel`, and previous-focus restoration (matching `ResourceWorkspace.tsx` and `DraftSaveDialog.tsx`).
- Existing CSS custom properties and `focus-visible` outlines in `styles.css`.

Representative example:

```ts
export interface SourceFieldConflict {
	readonly id: string;
	readonly resourceId: string;
	readonly resourceLabel: string;
	readonly resourceType: string;
	readonly fieldPath: string;
	readonly scope: 'property' | 'setting' | 'binding';
	readonly key: string;
	readonly baseValue: unknown;
	readonly studioValue: unknown;
	readonly sourceValue: unknown;
	readonly sensitive: boolean;
	readonly sourceRevision?: string;
}
```

---

## Testing Strategy

- **Unit tests (`src/sourceConflicts.test.ts` & `src/historyRebase.test.ts`):**
  - **Non-overlapping edits:** Studio edits `settings.sku_name` while source edits `settings.location` → **0 conflicts**, both changes appear in rebased `Architecture`.
  - **Same-field conflict detection:** Both Studio and source change `settings.sku_name` (or `region`, `label`, `fieldBindings.location`) to different values → conflict detected with exact `baseValue`, `studioValue`, `sourceValue`, `sourceRevision`; Studio's value is preserved on rebase rather than silently overwritten.
  - **Convergent edits:** Both Studio and source change the same field to the *same* value → **0 conflicts**.
  - **Opaque ID shifts:** Resource shifts from `node-1` to `node-2` during refresh while keeping canonical Terraform address `azurerm_storage_account.logs` → conflict still detected under the new `resourceId` without false mismatches.
  - **Secret redaction:** Fields matching sensitive patterns (`password`, `secret`, `token`, `api_key`, `private_key`, `connection_string`, `credential`, `sas_token`) set `sensitive: true` and format display text as `[Redacted sensitive value]` — verified raw secret never appears in formatted preview text.
  - **Resolution & undo semantics:**
    - `Keep Studio` removes the conflict without mutating `Architecture`.
    - `Use Source` applies the source value via one semantic `Architecture` action (`model.ts` reducer) so one `undo` restores Studio's value cleanly.
    - `Decide later` / cancel leaves both `Architecture` and pending conflicts unchanged.
  - **Newer refresh reconciliation:** A later `sourceRevision` updates pending conflicts to the newest `sourceValue` and clears any conflict whose new `sourceValue` now equals Studio's value.
- **Full regression suite:** `corepack pnpm --dir extensions/cloudforge/studio check`, `corepack pnpm --dir extensions/cloudforge/studio test`, and `corepack pnpm --dir extensions/cloudforge/studio build:webview` all pass cleanly.

---

## Boundaries

### Always Do
- Keep one `Architecture` model and one semantic undo history (`model.ts`); never create a second editable architecture for conflicts.
- Keep default `rebaseSnapshot` / `rebaseHistory` backwards-compatible when `preserveConflicts` is not passed so existing tests and callers remain predictable, while passing `preserveConflicts: true` on hosted Studio source refreshes.
- Redact sensitive field values before formatting conflict previews in `SourceConflictDialog.tsx`.
- Restore keyboard focus to the trigger button when `SourceConflictDialog` closes.

### Ask First
- Changing Backend Rust service code or `docs/protocol/cloudforge-service-v1.md`.
- Adding any new npm/pnpm dependency.
- Automatically saving or writing `.tf` files when resolving a conflict (resolution updates the in-memory Studio draft only; disk writes stay behind the existing guarded Save flow).

### Never Do
- Never silently overwrite Studio's unsaved field value with incoming source on a same-field conflict during hosted refresh.
- Never write to disk, trigger Terraform/OpenTofu, or auto-resolve conflicts via last-write-wins.
- Never display raw sensitive values (`password`, `secret`, `token`, `key`, etc.) in conflict summaries or status messages.
- Never show persistent conflict UI chrome when `pendingConflicts.length === 0`.

---

## Success Criteria

1. On a hosted refresh where Studio and Terraform source edit *different* fields of the same resource, both edits merge cleanly with **0 conflicts**.
2. On a hosted refresh where Studio and Terraform source edit the *same* field to different values (including across opaque Rust node ID remaps), Studio detects the conflict, preserves Studio's draft value in the single `Architecture`, and surfaces a compact contextual banner (`N source conflict(s) to review`).
3. Opening the native `<dialog>` shows each conflict's resource, field, `sourceRevision`, and secret-redacted **Studio draft** vs. **Terraform source** values with keyboard-accessible **Keep Studio**, **Use Source**, bulk actions, and **Decide later** (no-op).
4. Resolving via **Use Source** records one undoable Studio semantic history step (Ctrl+Z reverts it); resolving via **Keep Studio** clears the conflict without touching disk; a newer source refresh updates/clears stale conflicts cleanly.
5. `corepack pnpm --dir extensions/cloudforge/studio check`, `corepack pnpm --dir extensions/cloudforge/studio test` (including `src/sourceConflicts.test.ts`), and `corepack pnpm --dir extensions/cloudforge/studio build:webview` all pass with zero failures.

---

## Out of Scope (Deferred)

- **Automatic 3-way text merge inside arbitrary HCL expressions or multi-line JSON policies:** V1 detects conflicts at the field/setting/binding level and lets the user choose **Keep Studio** or **Use Source**; finer expression-level merging is deferred.
- **Resource deletion vs. Studio edit conflict dialog (when source deletes an entire resource the user edited in Studio):** V1 focuses on same-field conflicts on matching resources; delete-vs-modify recovery is a follow-up delta.
- **Live unsaved-buffer conflict projection from native VS Code editors:** Wired once Backend Gate B (`ephemeral-buffer-snapshot`) lands — this V1 already works on today's disk-backed refreshes AND will immediately reuse the exact same conflict detector when live buffer snapshots arrive.

---

## Open Questions

1. **Default conflict preservation on refresh:** When a same-field conflict is detected during a refresh, keeping **Studio's value** on canvas until the user chooses **Keep Studio** or **Use Source** ensures unsaved canvas edits are never lost unexpectedly. Do you prefer keeping Studio's value pending resolution (recommended), or adopting incoming source on canvas pending resolution?
2. **Guarded Save while conflicts are unresolved:** If the user clicks **Save** in Studio while conflicts are still pending in the banner, should Studio open the **Review conflicts** dialog first so they resolve them explicitly before generating a save preview (recommended), or allow saving with a warning?
