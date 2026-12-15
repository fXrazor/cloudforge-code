# Spec: Guided Provider & Registry Discovery (M5) — V1

**Status:** Approved — user authorized implementation on 2 December 2026.  
**Module ID:** `provider-package-discovery` (Milestone M5: `T13`–`T16`)  
**Parent Decision Record:** [GATE-A-DECISIONS.md](../docs/cloudforge/terraform-workspace/GATE-A-DECISIONS.md)  
**Repository Scope:** CloudForge Code OSS desktop extension only (`E:\Orca\CloudForge-Code\swordtail`, no Backend Rust or protocol changes).

---

## Objective

Give CloudForge users a clear, guided, Desktop-only experience for discovering, comparing, and managing Terraform and OpenTofu providers without confusing registry hosts, local archives, extracted schemas, Terraform modules, or CloudForge templates.

### Verified Registry Host Capability Matrix (`T13` Source Evidence)

Inspected against CloudForge Code `a5ea542e501` and CloudForge Backend `2129722` (read-only):

| Capability | `registry.terraform.io` | `registry.opentofu.org` | Source Evidence |
|---|---|---|---|
| **Version list API (`listProviderVersions`)** | Supported (`GET https://registry.terraform.io/v1/providers/<ns>/<type>/versions`, 20 s timeout, 4 MiB max, 24 h cache, 200 versions max, prereleases filtered, stale fallback) | Supported (`GET https://registry.opentofu.org/v1/providers/<ns>/<type>/versions`, identical protocol, bounds, and cache) | Backend `service/src/registry_service.rs:1-106` |
| **Package download (`downloadProviderPackage`)** | Supported via local `tofu`/`terraform providers mirror` with checksum & signature verification | Supported via local `tofu`/`terraform providers mirror` with explicit `source = "registry.opentofu.org/<ns>/<type>"` | Backend `service/src/mirror_service.rs:806-945` |
| **Public web page (`Show in Registry`)** | `https://registry.terraform.io/providers/<ns>/<type>/<version\|latest>` | `https://search.opentofu.org/provider/<ns>/<type>[/v<version>]` | Desktop `extensions/cloudforge/src/providers/providersView.ts:294-307` |
| **Remote full-text registry search** | Not supported (curated groups + explicit `Browse Another Provider…` address entry) | Not supported (curated groups + explicit `Browse Another Provider…` address entry) | Desktop `extensions/cloudforge/src/providers/model.ts:290-318` |

### User Stories & Core Requirements

1. **Split Sidebar Navigation under One `Providers` Rail Icon (`T14`):**
   - Retain one `cloudforge-providers` Activity Bar container (using a neutral Codicon/SVG mark rather than an uncleared Terraform brand mark) so Activity Bar space is preserved per the canvas-first rule.
   - Replace the single monolithic `cloudforge.providers` tree with **four distinct, collapsible VS Code views** inside the `cloudforge-providers` container:
     1. **In This Architecture** (`cloudforge.providers.project`) — project requirements, `.terraform.lock.hcl` status, registry host provenance, and next step.
     2. **Downloaded** (`cloudforge.providers.installed`) — locally mirrored packages and imported schema snapshots, showing exact registry host, platforms, schema state, and project usage.
     3. **Terraform Registry** (`cloudforge.providers.terraformRegistry`) — curated `registry.terraform.io` browse groups + explicit `Browse Another Provider…` (defaulting host to `registry.terraform.io`).
     4. **OpenTofu Registry** (`cloudforge.providers.opentofuRegistry`) — curated `registry.opentofu.org` browse groups + explicit `Browse Another Provider…` (defaulting host to `registry.opentofu.org`).
   - Users can collapse/expand each view independently or natively drag any view onto the Activity Bar in VS Code.
   - Keep `cloudforge.providers` focus/reveal commands working cleanly (retargeting to `cloudforge.providers.project.focus` so existing callers never break).

2. **Matching Provider Library Tabs & Guided Compatibility/Lifecycle (`T15`):**
   - Update the Provider Library webview tabs from 3 (`Downloaded`, `Browse Registry`, `In This Architecture`) to 4 explicit views:
     - **In This Architecture**
     - **Downloaded**
     - **Terraform Registry** (`registry.terraform.io`)
     - **OpenTofu Registry** (`registry.opentofu.org`)
   - Use a neutral icon/header treatment in the Provider Library hero (remove `terraform-mark.svg` until HashiCorp/OpenTofu trademark rights are cleared) and accurate copy covering both Terraform and OpenTofu providers.
   - For every curated provider, display **concise purpose guidance** and explicit **registry host provenance** (`registry.terraform.io` vs `registry.opentofu.org`).
   - Explicitly distinguish **Azure / Entra providers** with accurate guidance and Studio-support boundaries:
     - `hashicorp/azurerm` — Azure Resource Manager (Studio visual forms supported)
     - `azure/azapi` — Azure Resource Manager REST API / preview resources (Studio visual forms supported where catalogued)
     - `hashicorp/azuread` — Microsoft Entra ID directory/identity resources (note clearly that Studio visual resource forms are not bundled; edit via Terraform HCL)
   - For each provider release in the Library version table and sidebar tooltips, surface **constraint fit** against the active architecture's `required_providers` constraint (using existing `versionMatchesConstraint`), distinguishing:
     - `Fits constraint` vs. `Outside constraint` (when the open architecture declares a constraint for that canonical address)
     - `Locked in project` (`Used here`)
     - `Latest listed` (explicitly NOT labeled "recommended" or "compatible")
     - Local lifecycle states separately: `Package cached` vs. `Schema only`, `Schema ready` vs. `Schema pending`, target platform (`windows_amd64` etc.), and `Offline / stale list` when cached metadata is stale.
   - Never trigger downloads, schema extraction, init, validate, plan, or file edits when switching tabs, selecting a provider, or expanding a tree node.

3. **Explicit Package Taxonomy (`T16`):**
   - Make clear in the Provider Library and sidebar views that **Providers**, **Provider Schemas**, **Terraform Modules**, and **CloudForge Templates** are distinct artifacts with separate stores and lifecycles:
     - Include a compact, collapsible or contextual **Artifact Guide** note in the Provider Library explaining the distinction (without adding persistent chrome that competes with content).
     - Never present a downloaded provider binary as a schema, a schema snapshot as an executable binary, a provider as a Terraform module, or a template package as a provider.
     - Preserve separate entry points (e.g., Provider Library never merges Template Library packages or Module Import into a unified "installed packages" list).

---

## Tech Stack

- **Platform:** VS Code / Code OSS Extension API (`vscode` ^1.74.0, pinned repo `src/vscode-dts/vscode.d.ts`)
- **Language:** TypeScript (strict, `extensions/cloudforge/tsconfig.json`) + Vanilla JS/CSS for the isolated Provider Library webview (`resources/providers/library.js`, `library.css`)
- **Runtime / Test Runner:** Node.js `v24.22.1` built-in `node:test` and `node:assert/strict` (native TypeScript execution)
- **Dependencies:** Zero new runtime or dev dependencies. Reuse existing `vscode.ThemeIcon` / Codicons, `vscode.l10n.t(...)`, and existing extension helpers.

---

## Commands

All commands run from the worktree root (`E:\Orca\CloudForge-Code\swordtail`):

```powershell
# Typecheck the CloudForge extension
.\node_modules\.bin\tsc.cmd -p extensions\cloudforge\tsconfig.json --noEmit

# Run focused provider unit tests
node --test extensions\cloudforge\test\providersView.test.ts

# Run full CloudForge extension unit test suite
node --test extensions\cloudforge\test\*.test.ts

# Check Provider Library webview script syntax
node --check extensions\cloudforge\resources\providers\library.js

# Validate package.json and package.nls.json JSON syntax
node -e "JSON.parse(require('fs').readFileSync('extensions/cloudforge/package.json','utf8')); JSON.parse(require('fs').readFileSync('extensions/cloudforge/package.nls.json','utf8')); console.log('JSON OK')"

# Check diff hygiene
git diff --check
```

---

## Project Structure

```text
extensions/cloudforge/
├── package.json                       → Activity Bar container (neutral icon), 4 split views under cloudforge-providers, view menus/context rules
├── package.nls.json                   → Localized labels for the 4 views and commands
├── src/
│   ├── extension.ts                   → Register the 4 TreeView instances, focus/reveal commands, and host-scoped Browse Another Provider
│   └── providers/
│       ├── model.ts                   → Pure, zero-vscode presentation model: registry catalog builders (Terraform & OpenTofu), host helpers, constraint-fit status, purpose/taxonomy metadata, strict webview message parser
│       ├── providersView.ts           → Shared data controller + 4 focused TreeDataProvider projections (project, installed, terraformRegistry, opentofuRegistry) + neutral icons & tooltips
│       └── libraryPanel.ts            → Provider Library WebviewPanel host (4 tabs, neutral header mark, strict message handling)
├── resources/providers/
│   ├── library.js                     → Webview UI: 4 tabs, registry host badge, purpose/boundary note, constraint-fit & lifecycle badges, collapsible artifact taxonomy note
│   └── library.css                    → Accessible focus/badge/contrast styles for light, dark, and high-contrast themes
└── test/
    └── providersView.test.ts          → Unit tests for both registries, host provenance, constraint-fit classification, Entra metadata, taxonomy copy helpers, and strict message parsing
```

---

## Code Style

Follow existing CloudForge extension conventions:
- Pure domain/presentation logic lives in `model.ts` with **zero `vscode` imports** so it is directly testable in `node --test`.
- Strict runtime validation on every webview message and service response (`parseProviderLibraryMessage`, `parseProviderVersions`).
- All user-facing strings in VS Code host code use `l10n.t(...)`; manifest strings use `%key%` in `package.nls.json`.
- Standard Microsoft copyright header at top of `.ts` / `.js` files, tabs for indentation, explicit `readonly` properties on model interfaces.

Representative example from `extensions/cloudforge/src/providers/model.ts`:

```ts
/** `hostname/namespace/type` with registry-safe segments. */
export function isProviderAddress(value: string): boolean {
	const parts = value.split('/');
	return parts.length === 3
		&& /^[a-z0-9.-]+$/i.test(parts[0])
		&& parts[0].includes('.')
		&& parts.slice(1).every(part => /^[a-z0-9_-]+$/i.test(part));
}

export type RegistryHost = 'registry.terraform.io' | 'registry.opentofu.org';

export function registryDisplayName(addressOrHost: string): string {
	const host = addressOrHost.includes('/') ? addressOrHost.split('/')[0] : addressOrHost;
	if (host === 'registry.terraform.io') { return 'Terraform Registry'; }
	if (host === 'registry.opentofu.org') { return 'OpenTofu Registry'; }
	return host;
}
```

---

## Testing Strategy

- **Unit tests (`node --test extensions/cloudforge/test/providersView.test.ts`):**
  - Curated browse catalog generation for both `registry.terraform.io` and `registry.opentofu.org` (no duplicate addresses within a registry, valid lowercase canonical addresses, non-empty purpose descriptions, Entra/AzureAD Studio-form boundary note).
  - Host identification & display labeling (`registry.terraform.io` → `Terraform Registry`, `registry.opentofu.org` → `OpenTofu Registry`, custom/other hosts preserved verbatim).
  - Constraint-fit classification (`fits`, `outside`, `none`) against project `required_providers` constraints, including prereleases and unparseable constraints.
  - Strict webview message parsing (`parseProviderLibraryMessage`), including any new host/registry parameter validation and rejection of malformed hosts/versions/actions.
  - Public registry page URL mapping (`registry.terraform.io` → `registry.terraform.io/providers/...`, `registry.opentofu.org` → `search.opentofu.org/provider/...`, unknown host → `undefined`).
  - Regression check that existing `buildProvidersModel`, `compareVersionsDesc`, `versionMatchesConstraint`, and `newestMatchingVersion` behavior remains intact.
- **Static & syntax verification:**
  - `tsc --noEmit` on `extensions/cloudforge/tsconfig.json`.
  - `node --check extensions/cloudforge/resources/providers/library.js`.
  - Full `node --test extensions/cloudforge/test/*.test.ts` suite passes with zero regressions.
- **Manual accessibility & Workbench checklist (recorded in handoff when built/tested in Code OSS):**
  - Keyboard-only navigation across all 4 sidebar views and all 4 Provider Library tabs, preserving focus on tab switch and search input.
  - Text + non-color state indicators in light, dark, and high-contrast themes; >= 24×24 CSS px interactive targets and visible focus outlines.
  - Screen-reader labels distinguish Terraform Registry vs. OpenTofu Registry without relying on icons.

---

## Boundaries

### Always Do
- Keep all registry network fetches, downloads, archive verification, and schema extraction behind existing Rust Backend RPCs (`listProviderVersions`, `downloadProviderPackage`, `extractProviderSchemaFromMirror`, etc.).
- Validate every webview message and external string strictly before passing to commands or rendering (`esc(...)` in `library.js`, strict parser in `model.ts`).
- Keep `In This Architecture` and `Downloaded` unified (non-duplicated) while displaying exact canonical registry host provenance on every provider row.
- Preserve existing command IDs and focus targets (or safely route them) so no existing Studio/extension links break.
- Run `tsc --noEmit`, `node --check`, and the full extension test suite before finishing any implementation slice.

### Ask First
- Adding any new Backend JSON-RPC method, modifying `docs/protocol/cloudforge-service-v1.md`, or touching `Z:\CloudForge-Backend`.
- Shipping any official HashiCorp Terraform or OpenTofu trademarked logo SVG (requires written/confirmed brand rights clearance first).
- Adding any new npm/pnpm dependency.
- Creating a second Activity Bar container instead of split views under `cloudforge-providers`.

### Never Do
- Never trigger provider downloads, schema extraction, `init`, `validate`, `plan`, or `apply` on view open, tab switch, provider selection, or search.
- Never label `Latest listed` as "recommended", "compatible", or "safe to upgrade".
- Never present a cached archive as schema-ready, a schema-only snapshot as an offline executable package, a provider as a Terraform module, or a CloudForge template as a provider.
- Never fabricate publisher verification, license, release notes, or platform availability not returned by Backend evidence.
- Never copy/embed third-party trademarked SVGs from `studio/assets/icon-library/` into the extension sidebar without confirmed rights.

---

## Success Criteria

1. **Verified Registry Capability Matrix (`T13`):** Both `registry.terraform.io` and `registry.opentofu.org` host capabilities (version list, mirror download, public web page, lack of remote full-text search) are documented with source anchors and reflected accurately in Desktop UI labels and fallback messages.
2. **Split Sidebar Navigation (`T14`):** Under the single `Providers` Activity Bar container (with a neutral icon, no uncleared brand mark), users see 4 independently collapsible views: **In This Architecture**, **Downloaded**, **Terraform Registry**, and **OpenTofu Registry**. Expanding a provider in either registry view queries that registry's canonical host (`registry.terraform.io/...` or `registry.opentofu.org/...`) and opens the matching public registry page (`registry.terraform.io` vs `search.opentofu.org`).
3. **Provider Library Parity & Guided Lifecycle (`T15`):** Provider Library exposes matching **In This Architecture**, **Downloaded**, **Terraform Registry**, and **OpenTofu Registry** tabs with a neutral header icon, curated purpose descriptions (including accurate AzureRM / AzAPI / Microsoft Entra ID `azuread` distinctions and Studio form coverage boundary), explicit registry host provenance, constraint-fit indicators (`Fits constraint` / `Outside constraint`) when an architecture declares a constraint, separate local archive vs. schema vs. platform badges, and clear offline/stale banners.
4. **Strict Artifact Taxonomy (`T16`):** A compact, contextual/collapsible taxonomy cue in the Provider Library distinguishes Providers, Provider Schemas, Terraform Modules, and CloudForge Templates; no UI label collapses these concepts or implies automatic installation/initialization.
5. **Accessibility & Safety:** All controls have visible text labels and accessible names, focus is preserved across tab switches and filter typing, no browse/select interaction triggers side effects, and all checks (`tsc --noEmit`, `node --check`, full `node --test extensions/cloudforge/test/*.test.ts`) pass cleanly.

---

## Out of Scope (Deferred to V2 / Later Milestones)

- **Live unsaved-buffer `required_providers` & `.terraform.lock.hcl` projection:** Deferred until Backend Gate B (`ephemeral-buffer-snapshot`) and Desktop M3 (`live-buffer-projection`) are approved and built.
- **Official Terraform and OpenTofu trademarked logo SVGs:** Deferred until HashiCorp/IBM and OpenTofu/Linux Foundation distributed-app trademark terms are formally cleared.
- **Remote registry full-text search / marketplace API & release-notes fetching:** Deferred — requires new Backend registry endpoints and caching/security review.
- **Editing `required_providers` constraints or `.terraform.lock.hcl` from the Provider Library:** Deferred — Package Management in V1 is read/discover + explicit local mirror/schema actions only (upgrade proposals stay in the separate `upgradeProvider` workflow).
- **Module Inspection UI expansion inside the Providers sidebar:** Deferred — Module Import remains in Studio's Resource Catalogue with clear taxonomy boundaries; no unified "dependencies installer" in V1.

---

## Open Questions

1. **Neutral Activity Bar & Library icon choice:** Replacing `resources/providers/terraform-mark.svg` on `cloudforge-providers` with VS Code's built-in `$(package)` (or a neutral geometric monochrome SVG in `resources/providers/`) clears the unverified Terraform trademark from the sidebar immediately. Do you prefer built-in `$(package)` / `$(extensions)` or a minimal neutral SVG? *(Note: `viewsContainers` in VS Code accepts `$(package)` or a monochrome SVG path — let's confirm which visual you prefer.)*
2. **Curated OpenTofu Registry provider list:** Should the initial curated **OpenTofu Registry** browse groups mirror the exact same 18 common providers as Terraform Registry (`azurerm`, `azapi`, `azuread`, `aws`, `google`, `google-beta`, `kubernetes`, `helm`, `random`, `null`, `local`, `tls`, `time`, `http`, `archive`, `github`, `cloudflare`, `datadog`) under `registry.opentofu.org/...` (plus `Browse Another Provider…`), or a smaller/different starter subset?

## Identity extension

The [approved identity modules](capability-map.md#independent-identity-providers-and-identity--access) extend the original scope. See [Identity & Access](../docs/cloudforge/identity-and-access.md) for provider activation, supported modes and ownership boundaries.
