# Implementation Plan: Structured Expression Control in ResourceWorkspace (M4 T11)

Source spec: [SPEC-structured-expression-builder.md](../spec/SPEC-structured-expression-builder.md)  
Decision record: [GATE-A-DECISIONS.md](../docs/cloudforge/terraform-workspace/GATE-A-DECISIONS.md)

## Overview

Add a bounded, deterministic structured expression builder for `varRef`, `resourceAttrRef`, and `stringTemplate` directly inside `ConfiguredValue.tsx` (used in `ResourceWorkspace` Parameters and Inspector), while preserving every unsupported HCL expression verbatim without normalization or rewriting.

## Architecture Decisions

- **Pure parser, validator & formatter (`studio/src/structuredExpression.ts`):** Zero React/DOM imports; parses only `var.<name>`, `<type>.<name>.<attr>`, and double-quoted `"..."` string templates containing plain text + `${var.<name>}` / `${<type>.<name>.<attr>}` segments (preserving `$${` literal escaping). Everything else returns `{ kind: 'unsupported', raw }` untouched.
- **Strict round-trip & escaping:** `formatStructuredExpression` escapes `\`, `"`, and literal `${` → `$${` in plain text segments, and `parseStructuredExpression` unescapes `$${` back to literal `${` so round-trips are exact and injection-safe.
- **Opt-in canvas-first UI inside `ConfiguredValue.tsx`:** Keep the builder collapsed by default behind an **Edit expression** toggle button. When open, provide keyboard-operable controls for switching between supported modes (`Variable`, `Resource attribute`, `Text template`), adding/editing/removing segments, deterministic validation (`role="status"`), non-sensitive live preview via existing `expressionPreview`, and **Apply expression** / **Cancel**.
- **Single undoable edit via existing `onChange`:** Applying an expression delegates directly to `ConfiguredValue`'s `onChange(formatted)` prop, updating `terraformExtras` in one semantic `Architecture` undo step with zero new reducer actions or backend calls.

## Task List

### Phase 1: Pure Structured Expression Parser, Validator & Formatter (TDD)
- [x] Task 1: Build `studio/src/structuredExpression.ts` and `studio/src/structuredExpression.test.ts` with RED → GREEN TDD.

### Checkpoint: Foundation
- [x] Focused `structuredExpression.test.ts` + `terraformExpression.test.ts` pass (RED → GREEN verified) and Studio `check` is clean.

### Phase 2: Guided UI in `ConfiguredValue.tsx`, Styles & Test Registration
- [x] Task 2: Add opt-in structured expression builder UI to `studio/src/ConfiguredValue.tsx`, accessible compact styles in `studio/src/styles.css`, and register `src/structuredExpression.test.ts` in `studio/package.json`.

### Checkpoint: Complete
- [x] Studio `check`, full 40-file Studio test suite, and `build:webview` pass freshly.
- [x] `HANDOFF.md` and `GATE-A-DECISIONS.md` updated and slice committed cleanly.

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Partial parser misclassifies complex HCL (e.g. ternary or function inside `"${...}"`) | High | Strict character-by-character scanner inside quoted templates; any unrecognized `${...}` body immediately falls back to `{ kind: 'unsupported', raw }`. |
| Sensitive variable value leaks in live preview | High | Reuse existing `expressionPreview` which returns `undefined` whenever any referenced variable has `sensitive: true`. |
| Uncommitted builder state stays stale when switching selected resource | Medium | Reset local builder draft whenever `expression` prop changes or builder closes. |
