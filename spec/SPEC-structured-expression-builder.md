# Spec: Structured Expression Control in ResourceWorkspace (M4 T11) — V1

**Status:** Approved — user authorized V1 implementation (`ConfiguredValue`-scoped builder + automatic `$${` escaping) on 2 December 2026.  
**Module ID:** `structured-expression-builder` (Milestone M4: `T11`)  
**Parent Decision Record:** [GATE-A-DECISIONS.md](../docs/cloudforge/terraform-workspace/GATE-A-DECISIONS.md)  
**Repository Scope:** CloudForge Code OSS Studio only (`E:\Orca\CloudForge-Code\swordtail\extensions\cloudforge\studio`, zero Backend Rust or canonical protocol changes).

---

## Objective

Add one bounded, schema-safe structured expression builder directly inside Studio's existing `ResourceWorkspace` Parameters experience (`ConfiguredValue.tsx`), letting users compose and edit the most common Terraform reference and naming expressions without writing raw HCL—while strictly preserving unsupported HCL expressions untouched.

### Supported Construct Family (V1 Matrix)

| Construct | Example HCL | Structured Form Behavior |
|---|---|---|
| **Variable reference** (`varRef`) | `var.prefix` | Select any declared architecture variable (or type a valid Terraform identifier); optional one-click conversion to a string template |
| **Resource attribute reference** (`resourceAttrRef`) | `azurerm_resource_group.main.name` | Select an existing architecture resource and valid attribute name (`id`, `name`, `location`, etc.) |
| **String interpolation template** (`stringTemplate`) | `"${var.prefix}-${var.env}-logs"` or `"${azurerm_resource_group.main.name}-vnet"` | Ordered list of literal text segments + variable/resource-attribute interpolation tokens; add/remove/reorder/edit segments with live non-sensitive preview |
| **Everything else** (`unsupported`) | `cidrsubnet(...)`, `merge(...)`, `local.tags`, `a ? b : c`, `for` loops, `[0]` indexing, `data.*` | **Preserved verbatim as raw HCL**; builder stays unavailable and directs the user to the existing Terraform pane |

### User Outcome

- Users inspecting a field configured with a supported Terraform expression in `ResourceWorkspace` (or the Inspector Parameters tab) see an opt-in **Edit expression** control inside `ConfiguredValue` (collapsed by default to preserve canvas-first density).
- Users can build or edit `varRef`, `resourceAttrRef`, and `stringTemplate` expressions using keyboard-accessible controls with live deterministic validation and non-sensitive value preview (`expressionPreview`).
- Clicking **Apply expression** updates `terraformExtras` through the existing `onChange` callback as **one undoable Studio semantic edit**; clicking **Cancel** discards uncommitted builder state cleanly.
- Unsupported expressions are **never** normalized, rewritten, or silently dropped; the existing **Configure in Terraform** raw editor route remains intact.

---

## Tech Stack

- **UI / Model:** React 19.3, TypeScript 7.0 (`extensions/cloudforge/studio/tsconfig.json`), Lucide React icons, existing `ConfiguredValue.tsx` + `terraformExpression.ts`.
- **Runtime / Test Runner:** Node.js `v24.22.1` built-in `node:test` and `node:assert/strict`.
- **Bundler:** `extensions/cloudforge/studio/build.ts` (`esbuild`).
- **Dependencies:** Zero new dependencies.

---

## Commands

All commands run from the worktree root (`E:\Orca\CloudForge-Code\swordtail`):

```powershell
# Typecheck Studio
corepack pnpm --dir extensions/cloudforge/studio check

# Run focused structured-expression tests
corepack pnpm --dir extensions/cloudforge/studio exec node --test src/structuredExpression.test.ts src/terraformExpression.test.ts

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
├── package.json                       → Register `src/structuredExpression.test.ts` in the `test` script
├── src/
│   ├── structuredExpression.ts        → Pure parser, validator, and formatter for `varRef`, `resourceAttrRef`, `stringTemplate`, and `unsupported` (zero React/DOM imports)
│   ├── structuredExpression.test.ts   → Focused TDD unit tests covering round-trips, escaping, invalid inputs, unsupported preservation, and sensitive preview rules
│   ├── ConfiguredValue.tsx            → Add opt-in collapsible structured expression editor for supported forms + explicit unsupported-expression guidance
│   └── styles.css                     → Compact, keyboard-accessible builder styles matching existing `.configured-value` tokens
```

---

## Code Style

Follow existing Studio conventions:
- Pure parsing, validation, and formatting live in `structuredExpression.ts` with zero React/DOM imports so every edge case is tested directly under `node --test`.
- Discriminated unions with `readonly` fields; deterministic validation returning user-readable error strings without evaluating HCL.
- Reuse existing `expressionPreview`, `resourceIdentity`, `resourceDefinition`, and `ConfiguredValue`'s `onChange` callback (zero duplicate state or second architecture model).

Representative example:

```ts
export type TemplateSegment =
	| { readonly kind: 'text'; readonly value: string }
	| { readonly kind: 'var'; readonly name: string }
	| { readonly kind: 'resourceAttr'; readonly resourceType: string; readonly resourceName: string; readonly attribute: string };

export type StructuredExpression =
	| { readonly kind: 'varRef'; readonly name: string }
	| { readonly kind: 'resourceAttrRef'; readonly resourceType: string; readonly resourceName: string; readonly attribute: string }
	| { readonly kind: 'stringTemplate'; readonly segments: readonly TemplateSegment[] }
	| { readonly kind: 'unsupported'; readonly raw: string };
```

---

## Testing Strategy

- **Unit tests (`src/structuredExpression.test.ts`):**
  - **Round-trip fidelity:** `var.prefix`, `azurerm_resource_group.main.name`, `"${var.prefix}-gateway"`, `"${var.env}-${azurerm_resource_group.main.name}-01"`, escaped quotes/backslashes inside text segments all parse to exact ASTs and format back to identical HCL.
  - **Unsupported preservation:** `cidrsubnet(...)`, `merge(local.tags, ...)`, `data.azurerm_client_config.current.tenant_id`, `azurerm_subnet.a[0].id`, ternary `var.prod ? "a" : "b"`, `local.name`, bare numbers/booleans/lists, and unclosed quotes all parse as `{ kind: 'unsupported', raw }` without throwing or altering `raw`.
  - **Validation:** Rejects empty variable names, invalid Terraform identifiers (`1bad`, `a b`), empty resource attributes, empty template segment lists, and prevents `${` injection inside literal text segments by escaping `$${` cleanly.
  - **Sensitive preview safety:** Verifies live preview delegates to `expressionPreview` so sensitive variables never display plaintext previews.
- **Full regression suite:** `corepack pnpm --dir extensions/cloudforge/studio check`, full 40-file Studio test suite, and `build:webview` pass cleanly.

---

## Boundaries

### Always Do
- Keep `structuredExpression.ts` 100% pure (zero React/DOM/eval/network).
- Preserve any expression outside the 3 V1 forms as `{ kind: 'unsupported', raw }` without rewriting or normalizing it.
- Keep the builder collapsed/opt-in by default inside `ConfiguredValue` so ordinary form inspection stays uncluttered.
- Keep all controls keyboard-operable with visible labels (`aria-label`) and `focus-visible` rings; announce validation messages via `role="status"` without stealing focus.

### Ask First
- Expanding V1 beyond `varRef`, `resourceAttrRef`, and `stringTemplate` (e.g., adding Terraform functions like `cidrsubnet`/`merge` or conditionals).
- Changing Backend Rust service code or `docs/protocol/cloudforge-service-v1.md`.
- Adding any new npm/pnpm dependency.

### Never Do
- Never evaluate arbitrary HCL expressions or claim Terraform/provider validation ran.
- Never rewrite or silently simplify an `unsupported` expression.
- Never log expression text or display sensitive variable values in live previews.
- Never write files directly from the expression builder (edits update the single in-memory `Architecture` draft only).

---

## Success Criteria

1. `parseStructuredExpression` and `formatStructuredExpression` round-trip `varRef`, `resourceAttrRef`, and `stringTemplate` deterministically (including escaped quotes, backslashes, and `$${` literal escaping).
2. Unlisted HCL constructs (`cidrsubnet`, `merge`, `local.*`, `data.*`, indexed references, ternaries, loops, invalid syntax) parse strictly as `{ kind: 'unsupported', raw }` and are never modified by the control.
3. Inside `ConfiguredValue.tsx`, users can open **Edit expression** for supported expressions, edit/add/remove template segments or switch variable/resource-attribute operands via keyboard, see deterministic validation and non-sensitive preview, and click **Apply expression** (one undoable Studio edit) or **Cancel** (no-op).
4. For `unsupported` expressions, the builder clearly indicates raw-only editing and keeps the existing raw Terraform editor route intact.
5. `corepack pnpm --dir extensions/cloudforge/studio check`, full Studio unit tests (including `src/structuredExpression.test.ts`), and `build:webview` all pass with zero failures.

---

## Out of Scope (Deferred)

- **Function-call recipes (`cidrsubnet`, `merge`, `coalesce`, `format`, `join`) and conditional (`? :`) builders:** Deferred to a later V2 delta spec (and aligns with `expression-recipes`).
- **Adding a structured expression from scratch on a plain literal field that has no `terraformExtras` yet:** Deferred to V2 (V1 edits existing Terraform-configured fields inside `ConfiguredValue`, keeping scope minimal and safe).
- **Live provider-schema type checking of expression return types:** Deferred until provider-schema expression type checking is specified.

---

## Open Questions

1. **V1 entry point scope:** Should V1 limit the structured expression builder to fields already configured as Terraform expressions (`ConfiguredValue`, recommended — smallest safe slice that matches `T11`), or also add a "Build expression…" button on ordinary string fields to convert a plain string into an interpolated template?
2. **Literal `${` escaping:** When a user types literal `${` inside a plain text segment of a `stringTemplate`, should the formatter automatically escape it to `$${` (standard Terraform literal-dollar syntax, recommended) or show a validation error rejecting `${` in plain text?
