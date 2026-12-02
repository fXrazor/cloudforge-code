# CloudForge Terraform/OpenTofu workspace: executive and cross-repository handoff

**Status:** proposed engineering handoff only. The specification set is approved for planning, not implementation. No application changes, infrastructure operations, tests, builds, or installs are authorized by this document. Every gate below requires explicit approval; completing a gate is not blanket implementation permission.

**Evidence baseline:** Code OSS worktree revision `ac49a9d9748357bdad8669654b7a4ea1d653e42d` (clean at handoff); backend audit snapshot `9bf399fca636034ac3c8f8a70bc1009ef6f538ed`. These are evidence snapshots, not proof of the currently packaged product. Re-read both repository handoffs and current revisions before engineering starts.

## Executive synthesis

CloudForge already has an architecture canvas, `ResourceWorkspace` configuration dialog, generated CodePanel, native VS Code source editor, Technical Graph, provider Library/sidebar and backend-owned guarded file/package operations. The opportunity is to connect and guide these workflows, not replace them with a second IDE or another package concept. Retain one in-memory architecture model and semantic undo history; distinguish it from saved files, unsaved editor buffers, provider archives/schemas, module references, templates, profiles, and runtime state.

The approved direction is **dual authoring**: improve the existing visual canvas and configuration forms, add structured expression-building for supported constructs, and retain optional raw Terraform source editing. Unsaved raw edits should project live into Studio without saving. Invalid or incomplete input must remain intact and visible; the last valid projection may remain visible only when clearly marked stale. This is a read/parse/projection requirement, not a promise of arbitrary HCL round-trip, HCL execution, provider validation, plan/apply, or infrastructure access. Exact projection ownership, syntax support, conflict resolution and undo semantics remain open decisions.

Improve the existing Provider Library toward guided discovery and package management. Users must be able to identify and navigate Terraform and OpenTofu registry sources in the sidebar with explicit labels and accessible names. Local evidence shows one `Providers` activity-bar container, one `Browse Registry` tree section, Terraform-seeded catalogue entries, a generic provider-address parser and registry URL helpers for both hosts. Therefore OpenTofu has partial URL/address awareness, but a separate OpenTofu registry catalogue/navigation experience is not established.

The bundled theSVG index contains `opentofu.svg` and `terraform.svg`, but logo use is **not cleared** by the icon index's license metadata. First-party brand research found OpenTofu's official brand-artifacts repository and light/dark SVG variants; its trademark terms still require confirmation for a distributed app. The HashiCorp/IBM usage terms and a suitable official Terraform SVG remain unverified (brand pages returned HTTP 429). The existing Terraform mark in the Activity Bar is evidence of current UI, not rights approval. A visible text-label/neutral-icon fallback is required unless rights are confirmed.

## Capability disposition

| Capability | Disposition | Handoff intent / boundary |
| --- | --- | --- |
| Source safety | **Retain / Extend** | Keep guarded reads/writes, explicit trust, path validation and review. Add ephemeral buffer projection only after its contract and ownership are agreed; do not make reads into writes or execution. |
| Package management | **Improve / Consolidate** | Improve the existing Provider Library and service-backed package flow. Guide provider purpose, registry, compatibility, release and downloaded/schema states. Keep provider archive, provider schema, module reference, template package and design asset distinct. |
| Workspace | **Retain / Improve** | Preserve canvas, inspector, `ResourceWorkspace`, CodePanel and native editor; connect them through the one architecture model and explicit source states. |
| Guidance | **Extend** | Show why a resource/configuration is needed, evidence/provenance, safe next step and confidence. Never imply a plan or validation ran when it did not. |
| Variables | **Extend / Investigate** | Distinguish declarations, runtime-specific effective values and saved profiles. Protect secret values; profile storage and precedence need explicit decisions. |
| Modules/providers | **Improve / Investigate** | Keep module references separate from provider releases. Discover compatibility and source; no implicit downloads or unapproved execution. |
| Relationships | **Improve** | Evolve the existing Technical Graph with evidence and source/staleness context; keep graph state as presentation over the same architecture model. |
| State/outputs | **Extend / Investigate** | Start with metadata-only, clearly labelled state/output guidance. Do not imply remote-state access or expose sensitive values without an approved security contract. |
| Change review | **Consolidate / Extend** | Reuse guarded save/review and sanitized diagnostics. Keep source revision, target, provenance and stale status; do not initiate Terraform/OpenTofu operations. |

## Architecture and ownership model

```text
Saved Terraform/OpenTofu files (disk authority for saved configuration)
             |                           \
             | guarded reads              `-- guarded, reviewed writes only
             v
Backend source/package boundary <--- ephemeral coherent editor-buffer snapshot
             |                                (unsaved, versioned, never persisted)
             | bounded parse / evidence
             v
One Studio Architecture draft + semantic undo history
       |                    |                     |
  canvas/forms         source projection      graph/guidance
       \____________________|_____________________/
                      explicit reconciliation
```

This is conceptual, not an already implemented data path. The current extension observes saves and on-disk Terraform changes and schedules refreshes (`extensions\cloudforge\src\extension.ts:1889-1902`); that is not an unsaved-text bridge. The reviewed backend source revision covers bounded top-level `.tf`/`.tf.json` files, while `.tfvars`, `.terraform.lock.hcl` and local child-module contents are not covered by that token; module revision is separate. A complete multi-file input identity, parse contract and buffer-to-Studio merge contract do not yet exist in the evidence reviewed. Specify them before implementation.

**Authority invariants:** saved source remains the authority for saved configuration; an unsaved buffer is a versioned transient input; Studio's `Architecture` is a single in-memory structured draft, not a second persisted architecture. The live projection is not a silent save, formatter, source rewrite, or execution. Keep disk revision, each document version, buffer-set identity, parse result and Studio draft/history revision distinct. Capture files coherently, cancel/reject stale results, preserve invalid text, and never replace the user's unsaved edits with a projection. Unsupported syntax must be preserved as source and called out as unsupported, not normalized away or silently dropped.

### Data-flow alternatives and selected direction

1. **Disk-only refresh:** simpler and compatible with today's save/file-watch path, but it does not meet the approved unsaved-buffer requirement. Not the target.
2. **Live, read-only buffer projection:** selected behavior for raw-editor-to-Studio visibility. Projection is ephemeral, versioned and stale-aware; it never saves or executes. This still needs an approved ownership/merge design before implementation.
3. **Unqualified bidirectional parse/serialize:** rejected as a promise. Arbitrary HCL cannot be assumed to round-trip through a partial structured model. Form/canvas edits may affect only supported modeled constructs and must state how source is reconciled, preserved or explicitly reviewed.

## Provider Library and registry navigation

Observed source: the view is described as an "Extensions-style" provider sidebar (`extensions\cloudforge\src\providers\providersView.ts:6-9`). The extension contributes a `cloudforge-providers` Activity Bar container titled "Providers" with `resources/providers/terraform-mark.svg` (`extensions\cloudforge\package.json:862-868`; localized title in `package.nls.json:98-99`). Its one tree exposes "In This Project", "Downloaded" and "Browse Registry" (`providersView.ts:89-120,146-160`). Seeded browse entries use `registry.terraform.io` (`extensions\cloudforge\src\providers\model.ts:290-318`); typed addresses permit a generic hostname (`model.ts:64-70`), and the registry-page helper knows both `registry.terraform.io` and `registry.opentofu.org` (`providersView.ts:293-305`). This establishes mixed partial support, not two curated registry experiences or equivalent package-download behavior.

The bundled Studio icon index (theSVG revision `fb8fecae6cc048ebd25a595c94e54d14316b4871`) contains `terraform` and `opentofu`; its OpenTofu entry records CC0-1.0 and links to the official brand-artifacts source (`extensions\cloudforge\studio\assets\icon-library\index.json:1`, `...\thesvg\opentofu.svg:1`). However, first-party research of `opentofu/brand-artifacts` found MPL-2.0 text and trademark restrictions that do not grant logo/trademark rights; distributed-app sidebar use needs OpenTofu/Linux Foundation confirmation. The research identifies [search.opentofu.org](https://search.opentofu.org/) as the official OpenTofu registry site; do not assume the provider address host `registry.opentofu.org` is interchangeable with the website or backend download endpoint. The official mark variants are named for light/dark use, but their visual dimensions were not inspected. HashiCorp's Terraform license disclaims trademark/logo rights; official brand guidance and a suitable SVG were not verified due HTTP 429. Do not infer either mark is cleared from current code or library metadata.

**Recommended exploration, not a placement decision:** keep one existing Providers Activity Bar entry to limit persistent navigation clutter; make source selection visible within that view using labelled Terraform Registry and OpenTofu Registry subsections or filters. Compare with separate Activity Bar containers only if usability evidence shows an in-view source switch is undiscoverable. Logo is supplementary identification, never the only name or a color-only distinction. If rights are not confirmed, ship text labels and neutral source icons, not copied/unofficial branded artwork. If later approved, use official supplied light/dark variants without editing the SVG; verify the native extension packaging path (the current OpenTofu candidate is in Studio assets) and attribution/license requirements before shipping outside Studio. Meet sidebar target sizing (at least 24x24 CSS px or applicable WCAG spacing exception), visible focus, accessible name/role/selected state and 3:1 non-text contrast; test light/dark/high-contrast themes and screen readers. Registry marks identify the registry, not individual provider-package publishers.

## Confirmed direction versus decisions still open

**Confirmed:** nine modules are in scope; visual and raw authoring coexist; selected live sync includes unsaved raw-code edits; invalid text and conflicts must be shown safely; improve/reuse existing UI; package discovery should be guided; no implicit downloads, source loss, secret leakage or infrastructure execution; one semantic architecture/undo history; the registry distinction and official OpenTofu mark must be investigated in package management.

**Open and approval-blocking:** (1) exact source/Studio ownership and reconciliation direction; (2) supported HCL/JSON subset and parser behavior; (3) last-valid snapshot retention, stale labeling and unsupported construct display; (4) conflict resolution and undo granularity across disk, buffers, forms and graph; (5) atomic multi-file snapshot identity/revision and protocol compatibility; (6) how workspace trust gates projection and package access; (7) profile persistence, precedence and secret storage; (8) state/output exposure; (9) registry placement, curated catalogue coverage, OpenTofu service compatibility, official logo rights and any trademark approval; (10) performance budgets, cancellation/debounce and large-file limits. Do not fill these gaps with presumed backend support.

## Dependency graph, milestones and task index

The former broad tasks T02-T11 are retained as milestones below; `todo.md` decomposes them into repository-scoped future tasks. Every task has an owner boundary, likely scope estimate or explicit unknown, dependencies, UX states, security/performance considerations and acceptance evidence. The 1-5 file ranges are planning estimates only; confirm actual paths/counts after reviewing current revisions. A cross-repository task is marked as such and its file count is unknown rather than invented.

| Milestone | Preserved work-package scope | Task index | Approval gate |
| --- | --- | --- | --- |
| M1 - Source, ownership and safety decisions | Former T01 | T01 - Approve the cross-repository authority and behavior matrix | A |
| M2 - Bounded backend source projection | Former T02 | T02 - Specify the ephemeral source-snapshot protocol; T03 - Validate and identify ephemeral snapshots in the Backend; T04 - Return source diagnostics for the approved syntax subset | B |
| M3 - Live editor-buffer projection | Former T03-T04 | T05 - Capture a coherent set of open Terraform editor buffers; T06 - Send snapshots with debounce, cancellation and stale-response rejection; T07 - Label projection freshness and provenance in Studio; T08 - Preserve the last valid projection when a buffer becomes invalid | C |
| M4 - Dual authoring and reconciliation | Former T05 | T09 - Project supported source into the existing Architecture draft; T10 - Define and handle conflicts between raw buffers and Studio drafts; T11 - Add one approved structured expression control to ResourceWorkspace; T12 - Reconcile one structured Studio edit through guarded source review | D |
| M5 - Guided registry/package discovery | Former T06-T07 | T13 - Confirm and document Terraform/OpenTofu registry host capabilities; T14 - Add labeled registry-source navigation to the existing Providers view; T15 - Show provider release compatibility and package lifecycle in the Library; T16 - Separate module references from provider and template packages | E |
| M6 - Model, guidance and state surfaces | Former T08-T10 | T17 - Surface source-backed next-step guidance; T18 - Add relationship provenance to the Technical Graph; T19 - Return variable source metadata with secret-safe classifications; T20 - Display variable provenance and runtime-specific effective values; T21 - Show source-declared outputs as metadata, not runtime state; T22 - Preserve source provenance in guarded change review | F |
| M7 - Integrated readiness | Former T11 | T23 - Verify valid, invalid and stale live-buffer projection; T24 - Verify conflict resolution, undo and unsupported-source preservation; T25 - Verify registry identity and package lifecycle with fixtures; T26 - Review sidebar accessibility and brand fallback; T27 - Reconcile handoffs and record explicit implementation/release decision | G |

```mermaid
graph TD
  T01 --> T02
  T02 --> T03 --> T04
  T04 --> T05 --> T06 --> T07 --> T08
  T08 --> T09
  T09 --> T10
  T09 --> T11
  T10 --> T12
  T11 --> T12
  T01 --> T13 --> T14 --> T15 --> T16
  T07 --> T17
  T09 --> T17
  T09 --> T18
  T04 --> T19 --> T20
  T04 --> T21
  T12 --> T22
  T08 --> T23
  T12 --> T24
  T22 --> T24
  T23 --> T24
  T14 --> T25
  T15 --> T25
  T16 --> T25
  T14 --> T26
  T23 --> T27
  T24 --> T27
  T25 --> T27
  T26 --> T27
```

The registry stream may research capabilities after T01 while source-sync work is planned, but no shared protocol or package-download behavior may be implemented before its owning gate. Milestones in `todo.md` remain future work; an approved requirement/contract is not permission to implement.

## Approval checkpoints A-G

- **A - Product/authority contract:** approve saved source vs buffer vs Studio draft; supported syntax; owner boundaries; conflict/undo; trust; registry scope; secret/profile policy; explicit non-goals.
- **B - Backend contract:** approve ephemeral input shape, atomic snapshot identity, parse/diagnostic semantics, bounds, stale response handling, protocol compatibility and no persistence/execution.
- **C - Live projection:** approve buffer capture, version/race behavior, last-valid snapshot and invalid/incomplete states, without source writes.
- **D - Dual authoring:** approve supported form/expression subset, raw editor interaction, conflict resolution, source preservation and undo semantics.
- **E - Package management:** approve provider/package taxonomy, registry navigation placement, Terraform/OpenTofu support evidence, icon source/licensing and download-consent states.
- **F - Remaining model surfaces:** approve modules/relationships, variable precedence/profile secrecy, and state/output/change-review semantics.
- **G - Integrated readiness:** approve accessibility, theme, security, performance and cross-repo verification, then separately decide whether any implementation/release work is authorized.

## Risk register

| Risk | Impact | Mitigation / evidence needed |
| --- | --- | --- |
| Partial parsing is mistaken for lossless Terraform support | High | Publish supported-syntax matrix; preserve unsupported source; never promise arbitrary round-trip; test malformed and unknown constructs. |
| Buffer races produce a mixed-file view or overwrite newer edits | High | Atomic/coherent capture identity, document versions, cancellation, stale-result rejection and no implicit source writes. |
| One architecture draft is duplicated across modes | High | Keep one model/semantic undo; renderer and viewport stay presentation state; prove edits reconcile against explicit source identities. |
| Sensitive variable/state values appear in logs, diagnostics, AI context or previews | High | Classification/redaction and data-flow review before exposing values; test redaction; metadata-only default where ownership is unclear. |
| Registry identity is ambiguous or logo alone is inaccessible | Medium | Text labels and accessible names; registry-host provenance; keyboard/screen-reader/theme checks; no logo-only controls. |
| Logo reuse violates an asset boundary or is misconstrued as endorsement | High | Confirm both copyright and trademark use; until then use neutral icons/text. Existing SVG/license metadata is not trademark permission. |
| Browse selection is mistaken for download/installation | Medium | Distinguish discover, select, download, verify, extract/schema-ready and remove states; explicit user action/consent. |
| Live parsing degrades editor/Studio responsiveness | Medium/High | Define file/size/time budgets, debounce and cancellation from measurement; test large, incomplete and rapid-edit sequences. |
| Cross-repo protocol is inferred from mismatched snapshots | High | Reconcile current handoffs/revisions, define one named integration owner, record protocol version and compatibility before implementation. |

## Evidence and reference set

- Approved-for-planning Code specs: [workspace](specifications/workspace.md), [guidance](specifications/guidance.md), and [relationships](specifications/relationships.md). This planning approval is not implementation authorization.
- UI/package evidence: [workspace UI audit](specifications/ui-audit.md) and [provider package-selection investigation](specifications/provider-package-selection.md).
- Proposed Backend package-management, source-safety and modules/providers specs, plus the variables/state/outputs/change-review spec: [package management](specifications/package-management.md), [source safety](specifications/source-safety.md), [modules and providers](specifications/modules-providers.md), and [variables, state, outputs, and change review](specifications/variables-state-change-review.md). Treat these as proposed specifications and historical research snapshots, not current runtime capability.
- Supporting evidence: [Backend architecture audit](research/backend-architecture-audit.md), [provider catalogue/Entra audit](research/provider-catalogue-entra-audit.md), and [Terraform/OpenTofu configuration research](research/configuration-workspace-research.md).
- First-party registry-brand research: [registry sidebar brand research](research/registry-sidebar-brand-research.md). It reports OpenTofu trademark/usage caveats, unverified Terraform terms (HTTP 429), and WCAG guidance. No artwork was downloaded or copied.
- Source references in this handoff point at the Code revision above. The UI audit documents `ResourceWorkspace.tsx:46-108`, CodePanel (`CodePanel.tsx:14-66`), diagnostics (`diagnostics.ts:16-47`), graph CSS and storage/review evidence; those are code-inspection observations, not accessibility/performance test results.
- Official language references: [Terraform language](https://developer.hashicorp.com/terraform/language) and [OpenTofu language](https://opentofu.org/docs/language/). The companion research captured Terraform docs tagged v1.17.x and OpenTofu docs v1.13; these are documentation versions, not installed or verified runtimes. Refresh compatibility claims at implementation time.

## Execution boundary

This document is an evidence-based handoff, not a detailed implementation recipe, authorization, protocol change, migration, test command list, or release approval. Before future coding, re-read `HANDOFF.md` in both repositories and the canonical service protocol, check current branch/revision/working tree, refresh official brand/license research, and obtain applicable gate approval. No Terraform/OpenTofu command, plan/apply, state access or live infrastructure operation is part of this proposal.
