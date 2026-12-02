# Implementation Plan: Technical Graph Relationship Provenance & Accessible Evidence List (M6 T18)

Source spec: [SPEC-graph-relationship-provenance.md](../spec/SPEC-graph-relationship-provenance.md)  
Decision record: [GATE-A-DECISIONS.md](../docs/cloudforge/terraform-workspace/GATE-A-DECISIONS.md)

## Overview

Add explicit text provenance classes, source-revision freshness qualification, sensitive expression redaction, narrow boundary statements, consumer navigation actions, and a collapsible keyboard-accessible node relationship evidence list to Studio's existing `TechnicalGraph` `WhyPanel` without mutating `Architecture` or semantic undo history.

## Architecture Decisions

- **Pure provenance & list helper (`studio/src/graphProvenance.ts`):** Zero React/DOM imports; reuses `isSensitiveConflictField` from `sourceConflicts.ts` for consistent secret redaction across Studio. Classifies edges into `model-authored`, `source-backed`, `mixed`, or `unclassified`, qualifies freshness (`current`, `draft-modified`, `preview`), builds explicit `depends_on` vs. reference boundary wording, and derives deterministic incoming (`uses`) / outgoing (`usedBy`) edge lists honoring `showMembership`.
- **Presentation-only props on `TechnicalGraph` (`sourceRevision`, `draftModified`):** Passed straight from `App.tsx` (`hostSnapshot?.sourceRevision`, `canvasDirty`); never enters `Architecture` or undo history.
- **Secret-safe path-trace hops too:** Apply `sanitizeEvidenceExpression(hop.primaryField, hop.expression)` inside `WhyPanel`'s `Trace path to…` list so sensitive expressions cannot leak there either.
- **Canvas-first collapsible node list:** Render **Relationship evidence (N)** collapsed by default (`<details className="tg-why-edges">`) inside `WhyPanel` on the selected node, matching `Trace path to…` right above it.

## Task List

### Phase 1: Pure Provenance Classifier, Redactor & Node Edge List (TDD)
- [x] Task 1: Build `studio/src/graphProvenance.ts` and `studio/src/graphProvenance.test.ts` with RED → GREEN TDD.

### Checkpoint: Foundation
- [x] Focused `graphProvenance.test.ts`, `technicalGraph.test.ts`, and `technicalGraphContract.test.ts` pass (RED → GREEN verified) and Studio `check` is clean.

### Phase 2: Wire `TechnicalGraph.tsx`, `technical-graph.css`, `App.tsx` & `package.json`
- [x] Task 2: Upgrade `WhyPanel` edge view + node Relationship evidence list, redact path-hop expressions, wire `sourceRevision`/`draftModified` from `App.tsx`, add compact accessible CSS, and register `src/graphProvenance.test.ts` in `studio/package.json`.

### Checkpoint: Complete
- [x] Studio `check`, full 41-file Studio test suite, `build:webview`, and extension `tsc --noEmit` + `git diff --check` pass freshly.
- [x] `HANDOFF.md` and `GATE-A-DECISIONS.md` updated and slice committed cleanly.
