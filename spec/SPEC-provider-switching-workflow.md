# Spec Delta: Provider Switching & Deployment-Ready Workflow — V1

Status: implemented 11 Dec 2026 (approved; deploy gated on local errors; palette always follows selection)
Base: `spec/capability-map.md` modules `configuration-view`, `schema-input-expansion`
Related: `SPEC-catalogue-audit-fixes.md` (deferred item F: per-architecture default region), `SPEC-form-layout-refinement.md`

ASSUMPTIONS I'M MAKING:
1. Multi-provider architectures stay supported (resources carry their own provider; containment already requires same-provider parents, typed refs are provider-specific by type prefix).
2. Palette provider remains a browsing context, not an architecture mode — switching it never mutates the architecture.
3. Deployment stays host-guarded (native confirmation naming the account, plan-before-apply in the Rust service). This spec changes readiness surfacing, not the guard.
4. No protocol changes. Everything below is Studio-side (model + pure helpers + two components).
→ Correct these at approval and the plan changes.

---

## 1. How provider switching works today (evidence)

**Palette** (`ResourceCatalogue.tsx:35,55-61,106`): provider is component-local state (`useState<Provider>('azure')`), switched via a `<select>` with `ProviderMark`. Switching resets search/service/failure and loads that provider's catalogue snapshot (`loadCatalogue(provider)`), showing type count and a version popover (catalogue snapshot source/version + live workspace schema count/versions). Favourites/recent are provider-prefixed. This part is solid.

**Architecture** (`model.ts:101-120`, `fixture.ts:31-35`, `App.tsx:1957,1976,1996`):
- No architecture-level provider or region concept. Every new resource gets `region: providerRegions[provider][0]` — hard-coded UK-first defaults (UK South / eu-west-2 / europe-west2), regardless of project, account or palette history.
- Mixed-provider architectures render with no indication: a canvas with Azure + AWS looks identical to a single-provider one.
- Palette provider does **not** follow canvas selection: click an AWS resource while the palette shows Azure and the palette keeps showing Azure.

**Regions** (`serviceAdapter.ts:1330 resolveProviderRegions`, `ResourceFields.tsx:828`): live per-provider region payloads merge over the 4-entry fallbacks; the form Region picker works per resource. Offerings caches are keyed by location string per provider.

**Deployment** (`DeployPanel.tsx`, `IssuesPanel.tsx:15-45`, `App.tsx:2176`):
- Deploy / Destroy / Preview-plan buttons, gated only on hosted + workspace + engine + busy state.
- Host confirms natively naming the account; preview plan is credential-free (`-refresh=false`); readiness card shows dependencyReport (lockfile/providers), export audit, offline mirror.
- **No pre-flight surface:** local diagnostics (already computed in `App.tsx` as `findings`, shown in the Issues tab and workspace header) are not visible in Deploy, so a user can start Deploy with known local errors and only fail at plan time. DeployPanel receives only the host context — no findings, no architecture summary.

## 2. Target workflow

**Switching providers (palette):**
1. Palette provider select stays the browsing context (unchanged mechanics).
2. **Palette follows selection:** clicking a canvas resource of another provider switches the palette to that provider (one-way sync from selection; manual palette switching is never overridden because the sync only fires when selection changes).
3. **Architecture provider badge:** when the architecture contains >1 provider, the top bar shows e.g. `Azure + AWS` (pure helper `architectureProviders()`), so mixed state is visible before deploy.

**Defaults:**
4. **Per-architecture default regions** (`Architecture.defaultRegions?: Partial<Record<Provider,string>>`, additive/optional for old saves): set from the existing provider popover in the palette ("Default region for new {provider} resources" select, fallback region list). Placement uses `defaultRegionFor(architecture, provider)` instead of `providerRegions[provider][0]` at the three `App.tsx` creation sites. Old architectures without the field behave exactly as today.

**Deployment-ready:**
5. **Pre-flight checklist in DeployPanel** (rendered only when hosted, above the action buttons): workspace linked ✓/✗ · engine available ✓/✗ · local checks (N errors / M warnings, from the same `findings` App already computes, passed via host context counts) · providers in architecture vs lockfile (existing dependencyReport) · live schemas loaded count. Each row explains itself; failures link focus to Issues.
6. Deploy button gating: see open question Q1.

## 3. Implementation plan (phases, after approval)

| Phase | Change | Files | Verify |
|---|---|---|---|
| 0 | This spec + capability-map module row | `spec/` | approval |
| 1 | Pure helpers: `architectureProviders()` + `defaultRegionFor()` in `fixture.ts`; `Architecture.defaultRegions` field; new `setDefaultRegion` action in model reducer (mirrors `renameArchitecture`) | `fixture.ts`, `model.ts` | Node tests (model.test) |
| 2 | Placement sites use `defaultRegionFor` | `App.tsx` (3 sites) | existing tests |
| 3 | Palette: default-region select in provider popover; follow-selection sync (`selectedProvider` prop from App) | `ResourceCatalogue.tsx`, `App.tsx` | existing tests |
| 4 | Top-bar mixed-provider badge | `VisualTopbar.tsx`, `App.tsx` | existing tests |
| 5 | Deploy pre-flight checklist (`localErrors/localWarnings` on host context, computed in App) | `IssuesPanel.tsx` (context type), `DeployPanel.tsx`, `App.tsx` | existing tests |
| 6 | HANDOFF entry + Workbench visual pass | docs | manual |

No backend/protocol changes. No new dependencies.

## 4. Success criteria

1. New resources land in the architecture's chosen default region per provider; architectures without the field behave exactly as today.
2. Clicking a canvas resource switches the palette to that resource's provider; manual palette switching still works.
3. A mixed-provider architecture is visibly badged before deploy.
4. DeployPanel shows pre-flight state (workspace/engine/local errors) before the user commits to a plan; nothing deploys without the existing native confirmation.
5. `pnpm test` + `pnpm check` pass; old saved architectures load unchanged.

## 5. Out of scope (deferred)

- Cross-provider typed references (Terraform itself forbids most; design links remain visual only).
- Per-resource region override UI beyond the existing Region picker.
- Live region list in the palette popover (fallback list only in V1; form pickers already merge live regions).
- Deployment beyond the existing guarded host flow (no new apply paths).

## 6. Open questions

- **Q1:** Gate the Deploy button when local errors > 0, or warn-only (checklist red, button enabled, host plan surfaces the failure)?
- **Q2:** Palette-follows-selection: always sync, or only when the palette was not manually switched recently (complexity)? Spec proposes always-on-selection-change.
- **Q3:** Default-region select placement: palette provider popover (proposed) vs architecture settings surface elsewhere?

## Identity extension

The [approved identity modules](capability-map.md#independent-identity-providers-and-identity--access) extend the original scope. See [Identity & Access](../docs/cloudforge/identity-and-access.md) for provider activation, supported modes and ownership boundaries.
