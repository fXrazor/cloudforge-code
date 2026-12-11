# Spec Delta: Form Layout Refinement — V1

Status: implemented 11 Dec 2026 (approved by user; Connections as own section, Essential-only inline hints). Found during implementation: the tier IIFE returned only Essential — Recommended/Advanced JSX after the return was unreachable; the fragment rewrite fixes that.
Base: `spec/capability-map.md` modules `configuration-view` + `schema-block-editor`
Evidence: current source (below) + `docs/cloudforge/terraform-workspace/specifications/ui-audit.md`

ASSUMPTIONS I'M MAKING:
1. The 3-pane workspace (Code | Parameters | Context) stays. No new navigation rail, no second form system.
2. Live Terraform code remains a projection of the same Architecture/undo history; form edits keep flowing to the draft exactly as today.
3. Pure-logic first: tiering/ordering/open-state decisions live in `formTiers.ts` (tested in Node), components stay thin.
4. Existing CSS tokens/classes only; no new design-system dependency.
→ Correct these before approval and the plan changes.

---

## 1. Current layout — evidence map

`ResourceWorkspace` (`ResourceWorkspace.tsx:91-140`): dialog with header (back, identity,
local-checks summary, pane toggles, close), mobile tabs (Terraform / Parameters / Context),
three columns: `CodePanel` | `ResourceFields` | Context tabs (Connections / Variables / Checks).

`ResourceFields` render order today (`ResourceFields.tsx:789-931`):

| # | Section | Problem |
|---|---|---|
| 1 | Name | ✅ correct first |
| 2 | **Graphics** (icon picker, canvas label, icon size) | ❌ presentation noise before the actual task |
| 3 | **Metadata** (source file, inheritance + visual containers, Terraform identifier, change guide) | ❌ placement context buried; inheritance affects fields but reads as bookkeeping |
| 4 | Essential Parameters (Region picker first, then required) | ✅ right content, wrong position in page |
| 5 | Recommended (always open), Advanced (always closed) | ❌ inconsistent disclosure; a *configured* advanced field hides in a closed section |
| 6 | NestedBlocks (+ preset sections: VM images, SQL tiers, delegation, inline-rule conversion) | ❌ required blocks (e.g. `os_disk`) live far below Essential; presets interrupt block flow |
| 7 | Advanced properties / Additional configuration / Provider example / coverage gaps | ❌ four similarly-named "advanced-ish" sections with unclear boundaries |

Field level (`SchemaField.tsx:67-107`):
- Every field renders its full `description` permanently under the input **and** again in the help popover — long forms become a wall of repeated text.
- `riskGuidance` (the safety warning) is **popover-only** — invisible at the decision point. Only `fieldImpact` renders inline.
- Docs/tutorial links are two clicks away (label → CircleHelp popover → link), despite `fieldHelp.ts` already providing safe https URLs.
- Value-mode group (Value / Link / Variable) is powerful but unexplained; mode is only clear once a binding exists.
- Live-offerings panels repeat one pattern inline under fields, but VM-image/SQL presets render as separate sections inside NestedBlocks.

Strengths to keep: Name first; Region picker at top of Essential; checks summary in workspace header with click-through to the field (`focusResourceField`); "Changes update this resource and its Terraform draft" caption; tier classifier is pure and tested (`formTiers.ts`); every field always renders exactly once.

## 2. Design principles applied

1. **Task order, not schema order** (Azure Portal "Basics → Review", Brainboard properties panel): identity → placement/location → required → connections → recommended security → blocks → advanced → technical/source.
2. **Progressive disclosure with configured-field protection** (Baymard form research; GOV.UK): sections containing errors or user-set values are always open; empty optional sections are closed but badged with counts.
3. **Hints at the point of decision** (GOV.UK Design System): short hint text under the label for essential fields; warnings (`riskGuidance`, `fieldImpact`) inline, never popover-only; full description + docs in the help popover.
4. **Visibility of system status** (Nielsen #1): required-progress in the Basics header ("3 of 5 required complete"), per-section error/configured badges, draft status in the Parameters pane header ("Draft updates as you type — Save is guarded").
5. **Canvas-first** (repo rule, `AGENTS.md`): no new permanent chrome. Graphics/presentation moves last or behind the existing header icon affordance; nothing persistent is added that doesn't serve the current task.
6. **One model, live code** (existing architecture): the Code pane stays a projection; field focus from Checks and "Review Terraform" from Parameters use existing `focusResourceField` / `configureTerraform` paths.

## 3. Target hierarchy

```
[Header: identity · checks summary · pane toggles]        (unchanged)
Parameters pane:
  "Changes update this resource and its Terraform draft." [+ Review Terraform button]
  1. Basics                                    (always open)
       Name ─ Region ─ (required fields…)      "Required 3 of 5 complete"
       Placement line: "Inside rg-production · westeurope link" (existing container selects, compact)
  2. Connections & references                  (open if refs configured or errors)
       fields whose definition has refTypes, refs/inherited chips
  3. Recommended configuration                 (open only if errors/configured present)
  4. Blocks                                    (existing NestedBlocks; required blocks get
       an "Essential" badge + anchor link from Basics when missing)
  5. Advanced configuration                    (closed by default; auto-open on error/configured)
  6. Terraform & source                        (identifier, source file, additional configuration,
       provider example, coverage gaps — merged from today's Metadata/Advanced-properties/
       Additional-configuration/coverage sections)
  7. Presentation                              (Graphics: icon, canvas label, size — last, closed)
Right pane: Context tabs unchanged (Connections / Variables / Checks).
Left pane: Terraform code unchanged (sync modes, guarded save).
```

Field-level rules:
- Description text under input **only** for Essential tier, or when the field has an issue/`riskGuidance`; otherwise popover-only.
- `riskGuidance` renders inline as a warning line (same visual language as `fieldImpact`), in addition to the popover.
- Help affordance: CircleHelp popover stays; when `helpUrl` exists, add a direct external-link icon button next to it (one click to provider docs).
- Section summaries show count + error/configured badges, following the existing `schema-type` badge pattern.
- Required blocks missing from a new resource surface in Basics as anchor rows ("OS disk — required block, add below") that scroll/focus to the block — no duplicate editors.

## 4. User flows

**F1 — Place and configure a new resource.** Canvas → select type → workspace opens on Parameters at Basics: Name, Region (default from container), required fields inline. Connections next (pick NIC/subnet/disk from chips). Required-block anchor visible until satisfied. Blocks → Recommended → done. Code pane (already open) updates live.
**F2 — Edit a source-backed resource.** Open from canvas → same hierarchy; "Configured in Terraform" fields keep their existing card; Technical section holds identifier/source link. No field moves tier when it gains a value.
**F3 — Fix a check.** Checks tab issue → click → Parameters tab + field focus (exists today) — now also opens the containing section (new: section open-state is derived, so focus target is visible).
**F4 — Form → code → guarded save.** Edit fields → draft in Code pane updates → "Review Terraform" focuses code → existing guarded save/preview flow unchanged. The Parameters header states draft/save semantics before editing starts.

## 5. Implementation plan (phases, after approval)

| Phase | Change | Files | Verify |
|---|---|---|---|
| 0 | This spec + capability-map module row | `spec/` | human approval |
| 1 | Pure helpers in `formTiers.ts`: section ordering key, `sectionOpenState(tier, {hasErrors, hasConfigured, forceOpen})`, `requiredProgress()` from definitions+values | `formTiers.ts`, `formTiers.test.ts` | Node tests |
| 2 | `ResourceFields` restructure to §3 order: Basics (Name+Region+required+placement line), Connections grouping by `refTypes`, tier sections with badge/open-state, Blocks, Advanced, Terraform & source merge, Presentation last | `ResourceFields.tsx` | `pnpm check`, existing tests |
| 3 | `SchemaField`: tier-aware description policy, inline `riskGuidance`, direct docs-link icon | `SchemaField.tsx`, `fieldHelp.ts` (+tests) | Node tests for pure parts |
| 4 | Parameters header: draft-status line + "Review Terraform" button (existing `configureTerraform` path) | `ResourceWorkspace.tsx` | existing tests |
| 5 | CSS: section badge/anchor styles in existing stylesheets only; forced-colors/reduced-motion preserved | `styles.css` / `editor-refinement.css` | visual check in Workbench |
| 6 | Workbench pass: keyboard path, screen-reader names, narrow width, focus return | — | manual checklist in HANDOFF |

No backend/protocol changes. No new dependencies. No model changes.

## 6. Success criteria

1. A new resource can be fully configured top-to-bottom without scrolling past Graphics/Metadata; required progress is visible in Basics.
2. No configured or erroring field is ever inside a closed section on first render.
3. `riskGuidance` is visible without opening any popover; provider docs are one click from any field that has `helpUrl`.
4. Every field still renders exactly once (existing formBuildTerraform/providerForms tests stay green); `pnpm test` + `pnpm check` pass.
5. Form→code flow unchanged end-to-end (draft updates live; guarded save untouched).

## 7. Out of scope (deferred)

- Extracting a reusable form-component library / new design tokens.
- Moving live-offerings preset panels (VM images, SQL tiers) into their block fields.
- Per-architecture default region setting (spec `SPEC-catalogue-audit-fixes.md` deferred list).
- Mobile layout redesign (existing mobile tabs stay).

## 8. Open questions for approval

1. Connections as its own section between Basics and Recommended — or fold ref fields into Essential/Recommended by tier as today? (Spec proposes its own section: dependency order matches the canvas mental model.)
2. Description-under-input only for Essential — acceptable, or keep always-visible hints for non-technical users at the cost of form length?
3. Graphics demoted to last section — or removed from the form entirely (canvas context menu only)?
