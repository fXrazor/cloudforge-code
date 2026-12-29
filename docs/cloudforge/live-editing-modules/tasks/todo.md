# Agent handoffs and dependency checklist

[Plan](plan.md) · [Audit](../audit.md) · [Test IDs and commands](../tests.md) · [Decisions](../decisions.md)

**Integration owner — Codex.** Dale reviews each evidence checkpoint. Use one row as a bounded assignment. Handoffs define the work, not permission to push product changes or operate infrastructure. At plan delivery no implementation row is closed. Start only with the three read-only audits after review.

## Working agreement

- Fetch the named repositories from GitHub. Check branch, HEAD and status. Read each repository’s AGENTS.md and HANDOFF.md, the [protocol](https://github.com/fXrazor/cloudforge-backend/blob/4bb4fef03bc43e31c6580eb4dac6a8530128879a/docs/protocol/cloudforge-service-v1.md), [repository map](../../repository-map.md) and [existing workspace plan](../../terraform-workspace/plan.md). Check for changed assumptions against the [frozen baselines](../README.md). Do not scan Dale’s drives.
- One isolated worktree per repository and editing agent. No shared node_modules. Scope each draft to the row. Use `codex/live-modules-<id>` branches, with a provider suffix for parallel reviews. Record base and head, worktree, owned files, actual checks and next action in the appropriate HANDOFF.md. Integrator resolves shared-file ownership and sequences paired draft PRs. No automatic merges or installers.
- Code = cloudforge-code, relative to `extensions/cloudforge/`. Studio = `studio/src/` there. Rust = cloudforge-backend, relative to `service/`. Only the integration owner coordinates protocol revisions and shared registers. An agent who needs another owner’s file sends a contract and a failing case first. Keep `App.tsx`, `extension.ts`, protocol files, registrations and generated assets single-writer.
- Use repository-local spec-driven development and Ponytail. Check the existing reference implementation before adding abstractions. Use test-driven development for the first reproduction, CloudForge icons for symbol changes, Impeccable and accessibility engineering for UI review and verification-before-completion for results. Use CodeGraph first in indexed worktrees. Follow each repository’s documentation and tool rules.
- Each row includes tests. Limit a change to the named source areas and directly paired tests. Split further before editing if a row exceeds five files or spans separate repos. See [test commands](../tests.md) for Code, Studio and Rust. Do not treat a prior run as current proof.

## Phase 0 · Read-only assignments

| Done | ID and owner | Start after | Read and return | Acceptance |
|---|---|---|---|---|
| [ ] | A1 · Desktop editing investigator | Plan review | Trace Studio `App.tsx`, `CodePanel.tsx`, `ResourceFields.tsx`, `src/canvas/canvasPanel.ts` and `src/extension.ts`. Return the smallest L01 reproduction and event order, including the effect of moving a card. | Record failing and passing controls, timing, distinct unsaved buffers, version and on-disk diff. If unreproduced, retain the symptom and provide a trace plan. |
| [ ] | A2 · Native forms and regression owner | Plan review | Compare the five indexes, definitions, `formDefinition.ts`, `SchemaField.tsx` and shared controls. Capture old projects, templates, module forms and original screenshots. | Per-type inventory, baseline counts, accessibility and performance measurements, safe fixture copies. See L01, R01, M02, M06 and V01. |
| [ ] | A3 · Release reviewers | Plan review | Read pinned sources and register. Split Azure 01–21, 22–41, 42–61, AWS 01–19, 20–37, Google 01–19 and Entra 01–19. Return one evidence record per ID using the audit columns. | Reconcile 136 unique IDs against A2. Every input, output and declaration is accounted for or explicitly unresolved. No code execution or eligibility inferred from quantities. |

- [ ] **Checkpoint 0.** Codex reconciles A1–A3 with Dale. Record exact rollback surfaces, high-risk gaps, per-provider coverage and unresolved assumptions. No product edits before baseline review.

## Phase 1 · Reliable authoring

| Done | ID and owner | Start after | Narrow change | Acceptance |
|---|---|---|---|---|
| [ ] | L1 · Studio forms | Checkpoint 0 | Add the red L01 fixture. Trace `ResourceFields.tsx`, `ConfiguredValue.tsx`, `App.tsx` and `autoSaveQueue.ts`. Prove focused-field dirty detection and flushing at Save. | L01–L02. No drag, blur or arbitrary delay needed. Include nested controls. |
| [ ] | L2 · Desktop editing integration | L1 | Reconcile `CodePanel.tsx`, `src/canvas/liveProjection.ts`, `src/extension.ts` and the existing host bridge. Prove one versioned edit and one Undo in each direction before extending. | L02–L05. No echo, overwritten buffer or second Undo. Pair with a separate Rust change only for a demonstrated gap in `src/editor_projection.rs` or `src/draft_save.rs`. |
| [ ] | L3 · Change review owner | L2 | Adapt `sourceConflicts.ts` and existing `SourceConflictDialog.tsx`, `DraftSaveDialog.tsx` and `SaveAllDialog.tsx`. Keep guarded revision checks. | L04–L07. Disjoint merge, deletion clash, cancel, stale Save and multi-file review. |
| [ ] | L4 · File placement owner | L3 | Verify source ownership in `terraformProjection.ts`, `OrganiseFilesDialog.tsx` and `App.tsx`. Keep manual organisation and quiet the recurring prompt. | L08. New blocks respect file conventions and Organise files acts only on request. |

- [ ] **Checkpoint 1.** Demonstrate immediate Ctrl+S, a raw edit without Save, one Undo per edit, preserved invalid text and a reopened project. Pause module work on any data loss or native regression.

## Phases 2–3 · Rollback and a working mapped input

| Done | ID and owner | Start after | Narrow change | Acceptance |
|---|---|---|---|---|
| [ ] | R1 · Personal import owner | Checkpoint 1 | Separate compatibility lookup in `readyModules.ts` and `src/modules/reference.ts`. Route `ModuleImport.tsx` and the shared import action to safe source preview. | R01–R02. Empty discovery list, old pins, Git, local and code destination all work. |
| [ ] | R2 · Desktop navigation owner | R1 | Follow audit steps 2–3 as separate commits. First clean library, Quick add and context-menu routing. Then remove obsolete view contributions, activation and build references. | R03. No orphan actions, lost sources or inaccessible import. Reversal rehearsed. |
| [ ] | M1 · Rust inspection owner | Checkpoint 1 | Trace `src/modules.rs`, `src/project_index/extract.rs` and `links.rs` using a bounded local fixture. Return sanitised evidence for known, ambiguous, sensitive and missing mappings. | M01, M03, M08. Record protocol gaps separately. No remote execution, new workspace grants or arbitrary file access. |
| [ ] | M2 · Protocol integration owner | M1 | Reuse verified service fields. If insufficient, propose a versioned minimal contract with compatibility tests in backend protocol docs and then the paired Code bridge. | M01, M08. Test missing fields, stale revisions and incompatible service. Retain old read-only path. |
| [ ] | M3 · Studio mapping owner | M2, R1 | Trace one local and then pinned Azure NIC subnet via `serviceAdapter.ts`, `fieldBindings.ts` and `terraformProjection.ts`. Return protected reasons for ambiguous writes. | M01, M03. Only the exposed input changes. Verify the saved diff and Undo. |

- [ ] **Checkpoint 2.** R2 and M3 pass. Demonstrate a local import, existing public reference and NIC edit with unchanged source. No renderer removal until F1–F2 pass.

## Phase 4 · Editing and presentation

| Done | ID and owner | Start after | Narrow change | Acceptance |
|---|---|---|---|---|
| [ ] | F1 · Shared forms | Checkpoint 2 | Use `ResourceFields.tsx`, `SchemaField.tsx` and `ResourceWorkspace.tsx` for mapped controls and safe fallbacks. Compare with `ModuleFields.tsx`. | M02–M03. Single controlling field, help, tri-state, reset and metadata. |
| [ ] | F2 · Nested forms and security | F1 | Extend existing `BlockTools.tsx`, `ConfiguredValue.tsx` and `ResourceReferencePicker.tsx`. Trace `src/secretInput.ts` without exporting values. | M03–M05. Stable keys, protected inputs and secret checks pass. Only then complete audit step 4. |
| [ ] | F3 · Connections | F2 | Trace `fieldBindings.ts`, `fieldImpact.ts` and `outputs.ts`. Suggest only compatible references. | M04, M07. Preview shared effects, block cycles, retain existing assets. |
| [ ] | C1 · Canvas rendering | F1, R2 | Use `DesignCanvas.tsx`, `fixture.ts`, `coreIcons.ts` and the existing icon library. Render compact and expanded views of one call. | M06. Correct service icons, manual override, no duplicated root resources. |
| [ ] | C2 · Plan reconciliation | C1, M2 | Inspect `deployChanges.ts` and `TechnicalGraph.tsx`. Verify identity at the service boundary and reconcile only matching plan results. | M06, M08. Reordered instances, unknown counts, deletion, selection and layout retained correctly. |
| [ ] | C3 · Module lifecycle | C2, F3 | Split project instance navigation and lifecycle review into separate changes. Use `ModuleImport.tsx`, `readyModules.ts` and `src/modules/reference.ts`. | M07–M10. Reconnect, duplicate, review version changes, remove, Undo and reopen. |

- [ ] **Checkpoint 3.** Compare both sizes of the editor side by side with the baseline and a native VM. Review keyboard access, latency and security evidence before scaling.

## Phases 5–7 · Proof, selection and handback

| Done | ID and owner | Start after | Narrow change | Acceptance |
|---|---|---|---|---|
| [ ] | P1 · Paired pilot testers | Checkpoint 3 | Follow the seven fixtures in tests.md. One evidence packet per case. No release-specific form branches. | L01–L08, R01–R03 and applicable M01–M10 in each packet. |
| [ ] | P2 · Independent regression owner | P1 | Compare A2 baseline, ordinary projects and unsupported source. Recheck both repos on recorded commits. | V01–V02. Every pilot outcome documented, failures triaged and blocking failures fixed before expansion. |
| [ ] | Q1 · Provider reviewers | P2 | Revisit A3 evidence in disjoint batches. Each intended Include gets its own passing workflow evidence. | Q01–Q02. All 136 dispositions, including negative decisions and reasons. |
| [ ] | Q2 · Catalogue integration owner | Checkpoint 5 selection review | Prepare separately reviewed service data and matching desktop pins for qualifying IDs only. Preserve legacy recognition. | Q02, Q04. No unreviewed flags or mass publication. Verify remote agent insertion still blocked. |
| [ ] | Q3 · Provider library UX | Q2 | Integrate provider-only curated sections, filters and optional verified configurations in the existing picker. | Q03–Q04. No extra public page, banners or mixed normal results. |
| [ ] | V1 · Independent QA | Q3 | Repeat the release checklist against a clean pair. Rehearse rollback without changing user projects. | Evidence includes both source revisions, results, limitations and accessibility checks. |
| [ ] | V2 · Codex integration | V1 | Reconcile audit register, protocol record, agent guides if capabilities changed and both handoffs. | Dale receives linked drafts, outstanding gaps and a test checklist. Stop before merge or packaging. |

- [ ] **Checkpoint 4.** Review the seven pilot packets and independent regression results before Q1. Keep the two expansion drafts frozen.
- [ ] **Checkpoint 5.** Review every proposed Include and its exact pin before Q2. Review the provider picker and original resource library side by side before V1.
- [ ] **Checkpoint 6.** Confirm every mandatory case has a result. No merge, installer or discovery run follows from approval of a planning document.

## Return this with every assignment

`ID · owner · repo and isolated worktree · branch · base and head commits · paired revision · protocol · paths read or changed · fixture IDs · exact commands and results · observed versus inherited evidence · redacted diff and screenshots · failure and reversal steps · remaining risks · next owner and action`

Use Passed, Failed, Blocked or Not run. An unperformed check never passes by inference. Never include credentials, private configuration or customer Terraform in the report.
