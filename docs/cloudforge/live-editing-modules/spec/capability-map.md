# Capability map for review

This groups the agreed product decisions into proposed engineering boundaries. Review the boundaries and build order before assigning product edits. The [work plan](../tasks/plan.md) is the proposed sequence. The boundaries describe responsibilities within the current product.

| ID | Responsibility | Depends on |
|---|---|---|
| evidence | Save reproduction, native controls, legacy fixtures, frozen candidate audit and safety baselines | — |
| live-edit | Versioned edits between forms, canvas, Studio Code and Workbench, save, recovery, conflict review and Undo | evidence |
| module-import | One personal import and preview flow, existing reference compatibility and retirement of obsolete entry points | live-edit |
| module-map | Guarded source inspection, ownership, typed inputs, outputs, expressions, identity and effects | live-edit |
| module-forms | Shared fields, nested controls and child resource edits using verified mappings | module-map |
| module-canvas | Frames, icons, plan reconciliation, connections and project instance navigation | module-forms, module-import |
| pilot | Five pinned releases and two unfamiliar examples through all editing surfaces | module-canvas |
| components | Qualify releases, run per-release checks and show passing selections by provider | pilot |

**Build order** — evidence → live-edit → module-import and module-map → module-forms → module-canvas → pilot → components. Backend inspection can proceed alongside desktop import once the live-edit boundary is stable. Serialize changes to shared files. Integrate continuously and keep the previous usable path until its replacement passes.

**Guardrails** — one existing architecture per document scope, one coordinated edit history, one canonical service protocol. Retain the existing renderer and theme separation. The Rust service owns filesystem access, workspace grants and process operations. No installer or runner work. The deferred project features in decisions 23–27 stay outside this dependency chain.
