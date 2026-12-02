# Task List: Structured Expression Control in ResourceWorkspace (M4 T11)

Plan: [structured-expression-plan.md](structured-expression-plan.md)  
Spec: [SPEC-structured-expression-builder.md](../spec/SPEC-structured-expression-builder.md)

## Task 1: Build pure `structuredExpression.ts` parser, validator, and formatter (TDD)

**Description:** Create `extensions/cloudforge/studio/src/structuredExpression.ts` (zero React/DOM imports) implementing `parseStructuredExpression`, `validateStructuredExpression`, and `formatStructuredExpression` for `varRef`, `resourceAttrRef`, `stringTemplate`, and `unsupported`. Write failing tests first in `studio/src/structuredExpression.test.ts`, confirm RED, then implement to GREEN.

**Acceptance criteria:**
- [x] Round-trips `varRef`, `resourceAttrRef`, and `stringTemplate` (including escaped quotes, backslashes, and `$${` literal escaping).
- [x] Classifies functions, `local.*`, `data.*`, indexed `[0]` refs, ternaries, `for` loops, non-string literals, and malformed strings strictly as `{ kind: 'unsupported', raw }`.
- [x] Deterministic validator rejects invalid Terraform identifiers, empty resource attributes, and empty templates without throwing.

**Verification:**
- [x] Tests pass: `corepack pnpm --dir extensions/cloudforge/studio exec node --test src/structuredExpression.test.ts src/terraformExpression.test.ts`
- [x] Typecheck succeeds: `corepack pnpm --dir extensions/cloudforge/studio check`

**Dependencies:** None

**Files likely touched:**
- `extensions/cloudforge/studio/src/structuredExpression.ts`
- `extensions/cloudforge/studio/src/structuredExpression.test.ts`

**Estimated scope:** Small (2 files)

---

## Checkpoint: After Task 1
- [x] Focused expression tests pass (RED → GREEN verified)
- [x] Studio `tsc --noEmit` passes

---

## Task 2: Wire opt-in structured expression editor into `ConfiguredValue.tsx` and styles

**Description:** Extend `extensions/cloudforge/studio/src/ConfiguredValue.tsx` with a collapsed-by-default **Edit expression** toggle for supported expressions (`varRef`, `resourceAttrRef`, `stringTemplate`), allowing keyboard-accessible editing of operands and template segments, deterministic validation feedback (`role="status"`), non-sensitive live preview, **Apply expression** (via `onChange`), and **Cancel**. For `unsupported` expressions, show an explicit raw-only hint. Add compact styles in `studio/src/styles.css` and register `src/structuredExpression.test.ts` in `studio/package.json`.

**Acceptance criteria:**
- [x] Builder starts collapsed and adds zero clutter when closed.
- [x] Supported expressions can be edited and applied via `onChange` (one undoable Studio edit); Cancel discards local builder edits.
- [x] Unsupported expressions never open the builder and never rewrite raw HCL.
- [x] Sensitive variables never render plaintext previews.

**Verification:**
- [x] Typecheck succeeds: `corepack pnpm --dir extensions/cloudforge/studio check`
- [x] Full 40-file Studio test suite passes
- [x] Production webview build succeeds: `corepack pnpm --dir extensions/cloudforge/studio build:webview`
- [x] Diff hygiene passes: `git diff --check`

**Dependencies:** Task 1

**Files likely touched:**
- `extensions/cloudforge/studio/src/ConfiguredValue.tsx`
- `extensions/cloudforge/studio/src/styles.css`
- `extensions/cloudforge/studio/package.json`

**Estimated scope:** Small (3 files)

---

## Checkpoint: Complete
- [x] All acceptance criteria in `spec/SPEC-structured-expression-builder.md` met
- [x] Full Studio `check`, 40-file test suite, and `build:webview` pass freshly
- [x] `HANDOFF.md` and `GATE-A-DECISIONS.md` updated and committed cleanly
