# Spec: Technical Graph Relationship Provenance & Accessible Evidence List (M6 T18) — V1

**Status:** Approved — user authorized V1 implementation (collapsed-by-default relationship list, membership matching visible graph toggle) on 2 December 2026.  
**Module ID:** `graph-relationship-provenance` (Milestone M6: `T18`)  
**Parent Decision Record:** [GATE-A-DECISIONS.md](../docs/cloudforge/terraform-workspace/GATE-A-DECISIONS.md)  
**Repository Scope:** CloudForge Code OSS Studio only (`E:\Orca\CloudForge-Code\swordtail\extensions\cloudforge\studio`, zero Backend Rust or canonical protocol changes).

---

## Objective

Make every relationship displayed in Studio's existing **Technical Graph** explicitly attributable, secret-safe, freshness-aware, and keyboard-inspectable without creating a second architecture model or adding persistent toolbar chrome:

1. **Explicit Edge Provenance & Freshness Model (`graphProvenance.ts`):**
   - Classify every `GraphEdge` into a clear, non-ambiguous provenance class derived solely from its `evidence` and `confidence`:
     - `model-authored` (**Configured in Studio draft** — inherited parent or explicit field/resource binding)
     - `source-backed` (**Source-backed Terraform** — derived from parsed Terraform source files via service graph)
     - `mixed` (**Studio draft + Terraform source** — both configured draft and service evidence present)
     - `unclassified` (**Unclassified source link** — service edge without a reviewed semantic rule; never upgraded to a stronger claim)
   - Surface source revision provenance (`rev <short>`) and explicit freshness state (`current`, `draft-modified` when Studio has unsaved edits relative to the last disk revision, or `preview` when unhosted).
   - Redact expressions on sensitive field names (`password`, `secret`, `token`, `api_key`, `connection_string`, etc., reusing `isSensitiveConflictField`) so raw secret expressions never appear in edge evidence cards or path-hop previews.
   - Attach an explicit, narrow boundary statement to every edge inspection view (`Configured dependency evidence only; not observed network traffic, runtime health, or plan impact.`) and distinguish explicit `depends_on` ordering from value references.

2. **Enhanced Edge Provenance Card & Keyboard-Accessible Edge List in `TechnicalGraph.tsx`:**
   - Upgrade `WhyPanel` (edge view) to display:
     - Provenance badge (`Configured in Studio draft` / `Source-backed Terraform` / `Studio + source` / `Unclassified source link`) in text (not color alone)
     - Revision & freshness cue (e.g., `rev a1b2c3d4` + `Draft modified since last save — source edges reflect last saved revision` when `draftModified` is true)
     - Secret-safe evidence items (field path, redacted-safe expression, plain-language meaning, origin)
     - Explicit narrow boundary statement
     - Contextual actions to **Edit consumer** (`onEdit(edge.target)`) or **Open source** (`onOpenSource(edge.target)` when available)
   - Add a collapsible, keyboard-operable **Relationship evidence (N)** list (`<details className="tg-why-edges">`) inside `WhyPanel` for the selected node so keyboard and screen-reader users can inspect every incoming (`Uses`) and outgoing (`Used by`) edge's provenance and jump directly to its edge card without relying on clicking thin SVG graph lines.
   - Pass `sourceRevision` and `draftModified` from `App.tsx` into `TechnicalGraph` (presentation-only props; zero effect on `Architecture` or semantic undo history).

---

## Tech Stack

- **UI / Model:** React 19.3, TypeScript 7.0 (`extensions/cloudforge/studio/tsconfig.json`), Lucide React icons, existing `TechnicalGraph.tsx`, `technicalGraph.ts`, and `technical-graph.css`.
- **Runtime / Test Runner:** Node.js `v24.22.1` built-in `node:test` and `node:assert/strict`.
- **Bundler:** `extensions/cloudforge/studio/build.ts` (`esbuild`).
- **Dependencies:** Zero new dependencies.

---

## Commands

All commands run from the worktree root (`E:\Orca\CloudForge-Code\swordtail`):

```powershell
# Typecheck Studio
corepack pnpm --dir extensions/cloudforge/studio check

# Run focused graph provenance & technical graph tests
corepack pnpm --dir extensions/cloudforge/studio exec node --test src/graphProvenance.test.ts src/technicalGraph.test.ts src/technicalGraphContract.test.ts

# Run full Studio unit test suite
corepack pnpm --dir extensions/cloudforge/studio test

# Build Studio production webview bundle
corepack pnpm --dir extensions/cloudforge/studio build:webview

# Check diff hygiene
git diff --check
```

---

## Project Structure

```text
extensions/cloudforge/studio/
├── package.json                       → Register `src/graphProvenance.test.ts` in the `test` script
├── src/
│   ├── graphProvenance.ts             → Pure edge provenance classifier, freshness qualifier, secret-safe expression redactor, boundary copy helper, and deterministic node relationship evidence list builder (zero React/DOM imports)
│   ├── graphProvenance.test.ts        → Focused TDD unit tests for provenance classes, freshness/stale transitions, secret redaction, depends_on vs reference wording, and sorted node edge list
│   ├── TechnicalGraph.tsx             → Accept optional `sourceRevision` / `draftModified` props, render edge provenance/freshness/redacted evidence/boundary/actions in `WhyPanel`, redact path-hop expressions, and add collapsible keyboard-accessible Relationship evidence list for selected node
│   ├── technical-graph.css            → Compact accessible styles for provenance chips, freshness notes, and keyboard-accessible edge list
│   └── App.tsx                        → Pass existing `hostSnapshot?.sourceRevision` and `canvasDirty` into `TechnicalGraph`
```

---

## Code Style

Follow existing Studio Technical Graph conventions:
- Pure provenance and list derivation live in `graphProvenance.ts` with zero React/DOM imports, testable directly under `node --test`.
- Reuse `isSensitiveConflictField` from `sourceConflicts.ts` rather than duplicating secret-name regexes.
- Never mutate `Architecture` or push undo entries from graph inspection or presentation changes.

Representative example:

```ts
export type EdgeProvenanceClass = 'model-authored' | 'source-backed' | 'mixed' | 'unclassified';
export type EdgeFreshnessState = 'current' | 'draft-modified' | 'preview';

export interface EdgeProvenanceSummary {
	readonly provenanceClass: EdgeProvenanceClass;
	readonly provenanceLabel: string;
	readonly freshness: EdgeFreshnessState;
	readonly freshnessNote: string;
	readonly boundaryNote: string;
	readonly sourceRevisionShort?: string;
	readonly evidence: readonly SanitizedGraphEvidence[];
}
```

---

## Testing Strategy

- **Unit tests (`src/graphProvenance.test.ts`):**
  - **Provenance classification:** Correctly distinguishes `model-authored` (`inherited` / `binding`), `source-backed` (`service` with classified category), `mixed` (both configured and service evidence), and `unclassified` (`service` with `unclassified` category).
  - **Freshness transitions:** Hosted graph with unchanged draft → `'current'` (`rev <short>`); hosted graph with unsaved Studio edits (`draftModified: true`) → `'draft-modified'` with explicit warning that source-graph edges reflect the last saved revision; unhosted preview → `'preview'`.
  - **Secret redaction:** Evidence items on sensitive fields (`admin_password`, `client_secret`, `sas_token`, `connection_string`, etc.) mask `expression` as `[Redacted sensitive expression]` and set `redacted: true`; non-sensitive fields (`subnet_id`, `resource_group_name`) keep their safe reference text.
  - **Explicit `depends_on` wording:** Boundary/meaning notes distinguish explicit `depends_on` ordering from value references and never claim network traffic or runtime reachability.
  - **Node relationship list:** `nodeRelationshipEvidenceList(snapshot, nodeId)` deterministically separates incoming (`uses`) and outgoing (`usedBy`) non-membership edges sorted by peer label and field, with accurate provenance labels for keyboard traversal.
- **Full regression suite:** `corepack pnpm --dir extensions/cloudforge/studio check`, full 41-file Studio test suite, and `build:webview` pass cleanly.

---

## Boundaries

### Always Do
- Keep graph inspection, provenance chips, and the relationship list strictly presentation-only (never mutate `Architecture` or enter semantic undo history).
- Convey provenance class, freshness, unclassified status, and cycle warnings in visible text (never color alone).
- Redact sensitive field expressions across both `WhyPanel` edge evidence and path-trace hop details.
- Reuse existing `TechnicalGraph.tsx` and `WhyPanel` rather than introducing a separate dependency page.

### Ask First
- Changing Backend Rust graph parsing or `docs/protocol/cloudforge-service-v1.md`.
- Adding graph-gesture editing that writes `depends_on` or modifies HCL directly.
- Adding any new npm/pnpm dependency.

### Never Do
- Never infer edges from name similarity, layout proximity, or resource-type pairs alone.
- Never claim observed network traffic, runtime health, deployed existence, or outage prediction from static graph edges.
- Never display raw sensitive expressions in edge cards, tooltips, or path-trace steps.
- Never upgrade an `unclassified` service edge into a stronger semantic category without evidence.

---

## Success Criteria

1. Every selected edge in `TechnicalGraph` `WhyPanel` displays its text provenance class (`Configured in Studio draft`, `Source-backed Terraform`, `Studio + source`, or `Unclassified source link`), `sourceRevision` and freshness qualification (`current` / `draft-modified` / `preview`), secret-redacted evidence items, narrow boundary note, and contextual **Edit** / **Source** navigation to the consumer resource.
2. Selecting any resource node in `TechnicalGraph` exposes a collapsible, keyboard-accessible **Relationship evidence** list showing every incoming (`Uses`) and outgoing (`Used by`) edge with its provenance label, allowing direct keyboard jump into the edge's full evidence card.
3. Sensitive field expressions are redacted in both edge evidence cards and path-trace hops.
4. `corepack pnpm --dir extensions/cloudforge/studio check`, full 41-file Studio test suite (including `src/graphProvenance.test.ts`), and `build:webview` all pass with zero failures.

---

## Out of Scope (Deferred)

- **Live unsaved-buffer graph re-projection (`bufferSnapshotKey` per edge):** Deferred until Backend Gate B (`ephemeral-buffer-snapshot`) lands — the `freshness` contract (`'current' | 'draft-modified' | 'preview'`) is designed so `'provisional-buffer'` slots in cleanly later.
- **Standalone full-graph tabular matrix view for all 2,000 nodes:** V1 provides per-selected-node keyboard-accessible relationship evidence inside `WhyPanel`; a workspace-wide relationship table is deferred to V2 if needed.
- **Persistent graph layout / pin identity across Terraform resource renames:** Deferred to a separate persistence spec.

---

## Open Questions

1. **Relationship evidence list default state:** Keep the **Relationship evidence (N)** list inside `WhyPanel` **collapsed by default** (recommended — matches `Trace path to…` right above it and keeps the drawer compact per the canvas-first rule), or expanded by default whenever a node is selected?
2. **Membership edges (`azurerm_resource_group` scope membership) in the node evidence list:** Exclude resource-group membership edges by default unless the user toggled **Membership** on (recommended — matches the visible graph), or always include them in the list?

## Identity extension

The [approved identity modules](capability-map.md#independent-identity-providers-and-identity--access) extend the original scope. See [Identity & Access](../docs/cloudforge/identity-and-access.md) for provider activation, supported modes and ownership boundaries.
