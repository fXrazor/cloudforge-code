# Task List: Same-Field Source Conflict Detection & Resolution (M4 Studio)

Plan: [source-conflict-plan.md](source-conflict-plan.md)  
Spec: [SPEC-same-field-conflict-resolution.md](../spec/SPEC-same-field-conflict-resolution.md)

## Task 1: Build pure `sourceConflicts.ts` and conflict-preserving `historyRebase.ts` (TDD)

**Description:** Create `extensions/cloudforge/studio/src/sourceConflicts.ts` and extend `extensions/cloudforge/studio/src/historyRebase.ts` with opt-in `preserveConflicts` mode. Detect same-field conflicts across editable resource properties (`name`, `label`, `region`, `size`, `environment`, `parentId`, `visualParentId`), nested `settings`, and `fieldBindings` (aligned across opaque Rust node ID remaps). Implement sensitive-key redaction, display formatting, newer-refresh conflict reconciliation, and pure resolution application. Write failing tests first in `src/sourceConflicts.test.ts` and `src/historyRebase.test.ts`, confirm RED, then implement to GREEN.

**Acceptance criteria:**
- [x] Non-overlapping edits rebase cleanly with zero conflicts; convergent edits produce zero conflicts.
- [x] Same-field conflicts (including across opaque ID remaps) are detected with exact `baseValue`, `studioValue`, `sourceValue`, and `sourceRevision`; `preserveConflicts: true` keeps Studio's value on canvas.
- [x] Sensitive keys set `sensitive: true` and format as `[Redacted sensitive value]` with zero secret leakage.
- [x] `reconcilePendingConflicts` updates stale conflicts on newer refreshes and auto-clears conflicts when incoming source now matches Studio.
- [x] `applyConflictResolutions` applies chosen `Use Source` entries cleanly without mutating unrelated fields.

**Verification:**
- [x] Tests pass: `corepack pnpm --dir extensions/cloudforge/studio exec node --test src/sourceConflicts.test.ts src/historyRebase.test.ts`
- [x] Typecheck succeeds: `corepack pnpm --dir extensions/cloudforge/studio check`

**Dependencies:** None

**Files likely touched:**
- `extensions/cloudforge/studio/src/sourceConflicts.ts`
- `extensions/cloudforge/studio/src/sourceConflicts.test.ts`
- `extensions/cloudforge/studio/src/historyRebase.ts`
- `extensions/cloudforge/studio/src/historyRebase.test.ts`

**Estimated scope:** Medium (4 files)

---

## Checkpoint: After Task 1
- [x] Focused conflict and rebase tests pass (RED → GREEN verified)
- [x] Studio `tsc --noEmit` passes

---

## Task 2: Wire reducer action, accessible `SourceConflictDialog`, contextual banner, and save gate

**Description:** Add `preserveConflicts?: boolean` to `rebase` and an undoable `resolveSourceConflicts` action in `studio/src/model.ts`. Create accessible native `<dialog>` component `studio/src/SourceConflictDialog.tsx` with focus restoration, keyboard controls, redacted value previews, per-item **Keep Studio** / **Use Source**, bulk actions, and **Decide later**. Wire conflict detection on hosted `snapshot` and `resourceValues` refreshes, render a contextual banner only when `pendingConflicts.length > 0`, gate Save / Save All to open the conflict dialog when conflicts are unresolved, add styles to `studio/src/styles.css`, and register `src/sourceConflicts.test.ts` in `studio/package.json`.

**Acceptance criteria:**
- [x] Resolving via **Use Source** creates one undoable Studio semantic history step; Ctrl+Z restores Studio's value cleanly.
- [x] Resolving via **Keep Studio** clears the conflict without mutating `Architecture` or writing disk; **Decide later** changes nothing.
- [x] Clicking Save / Save All while conflicts are pending opens **Review conflicts** instead of previewing a conflicted save.
- [x] Zero conflict chrome is rendered when `pendingConflicts.length === 0`.

**Verification:**
- [x] Studio typecheck succeeds: `corepack pnpm --dir extensions/cloudforge/studio check`
- [x] Full Studio test suite passes: `corepack pnpm --dir extensions/cloudforge/studio test`
- [x] Webview production build succeeds: `corepack pnpm --dir extensions/cloudforge/studio build:webview`
- [x] Diff hygiene passes: `git diff --check`

**Dependencies:** Task 1

**Files likely touched:**
- `extensions/cloudforge/studio/src/model.ts`
- `extensions/cloudforge/studio/src/SourceConflictDialog.tsx`
- `extensions/cloudforge/studio/src/App.tsx`
- `extensions/cloudforge/studio/src/styles.css`
- `extensions/cloudforge/studio/package.json`

**Estimated scope:** Medium (5 files)

---

## Checkpoint: Complete
- [x] All acceptance criteria in `spec/SPEC-same-field-conflict-resolution.md` met
- [x] Full Studio `check`, `test`, and `build:webview` pass freshly
- [x] `HANDOFF.md` and `GATE-A-DECISIONS.md` updated
