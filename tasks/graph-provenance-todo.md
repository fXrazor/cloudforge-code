# Task List: Technical Graph Relationship Provenance & Accessible Evidence List (M6 T18)

Plan: [graph-provenance-plan.md](graph-provenance-plan.md)  
Spec: [SPEC-graph-relationship-provenance.md](../spec/SPEC-graph-relationship-provenance.md)

## Task 1: Build pure `graphProvenance.ts` classifier, redactor, and node evidence list (TDD)

**Description:** Create `extensions/cloudforge/studio/src/graphProvenance.ts` (zero React/DOM imports) implementing `summarizeEdgeProvenance`, `sanitizeEvidenceExpression`, and `nodeRelationshipEvidenceList`. Write failing tests first in `studio/src/graphProvenance.test.ts`, confirm RED, then implement to GREEN.

**Acceptance criteria:**
- [x] Classifies `model-authored`, `source-backed`, `mixed`, and `unclassified` edges accurately from `evidence` and `confidence`.
- [x] Qualifies `current`, `draft-modified`, and `preview` freshness with short `sourceRevision` when present.
- [x] Redacts sensitive field expressions (`password`, `secret`, `token`, `api_key`, `connection_string`, etc.) to `[Redacted sensitive expression]`.
- [x] Produces distinct boundary notes for explicit `depends_on` ordering vs. value references and never implies network traffic or runtime health.
- [x] `nodeRelationshipEvidenceList` sorts `uses` and `usedBy` deterministically and respects `includeMembership`.

**Verification:**
- [x] Tests pass: `corepack pnpm --dir extensions/cloudforge/studio exec node --test src/graphProvenance.test.ts src/technicalGraph.test.ts`
- [x] Typecheck succeeds: `corepack pnpm --dir extensions/cloudforge/studio check`

**Dependencies:** None

**Files likely touched:**
- `extensions/cloudforge/studio/src/graphProvenance.ts`
- `extensions/cloudforge/studio/src/graphProvenance.test.ts`

**Estimated scope:** Small (2 files)

---

## Checkpoint: After Task 1
- [x] Focused graph provenance tests pass (RED → GREEN verified)
- [x] Studio `tsc --noEmit` passes

---

## Task 2: Wire provenance UI, accessible node edge list, and props into `TechnicalGraph.tsx` and `App.tsx`

**Description:** Update `extensions/cloudforge/studio/src/TechnicalGraph.tsx` to accept optional `sourceRevision` and `draftModified`, upgrade `WhyPanel` edge cards with provenance badges, revision/freshness notice, redacted evidence, boundary note, and Edit/Source links to the consumer resource, redact path-trace hop expressions, and add the collapsed-by-default keyboard-accessible **Relationship evidence** list on selected nodes. Pass `hostSnapshot?.sourceRevision` and `canvasDirty` from `App.tsx`, add compact CSS in `technical-graph.css`, and register `src/graphProvenance.test.ts` in `studio/package.json`.

**Acceptance criteria:**
- [x] Edge card shows text provenance class, revision/freshness, redacted evidence, narrow boundary note, and Edit/Source navigation.
- [x] Selected node exposes collapsible keyboard-operable **Relationship evidence** list that jumps directly to any edge's provenance card.
- [x] Path-trace hops redact sensitive field expressions.
- [x] Zero mutations to `Architecture` or semantic undo history occur during graph inspection.

**Verification:**
- [x] Studio `check`, full 41-file Studio test suite, and `build:webview` pass
- [x] Extension `tsc --noEmit` and `git diff --check` pass

**Dependencies:** Task 1

**Files likely touched:**
- `extensions/cloudforge/studio/src/TechnicalGraph.tsx`
- `extensions/cloudforge/studio/src/technical-graph.css`
- `extensions/cloudforge/studio/src/App.tsx`
- `extensions/cloudforge/studio/package.json`

**Estimated scope:** Medium (4 files)

---

## Checkpoint: Complete
- [x] All acceptance criteria in `spec/SPEC-graph-relationship-provenance.md` met
- [x] Fresh verification passed; `HANDOFF.md` and `GATE-A-DECISIONS.md` updated and committed
