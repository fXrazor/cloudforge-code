# Spec Delta: Catalogue Audit Fixes — V1

Status: implemented 11 Dec 2026 (user approval: "implement them", audit §7.10 A–J; F/H-visual/J deferred per Out of Scope)
Base spec: `spec/capability-map.md` (modules `schema-block-editor`, `configuration-view`, `schema-input-expansion`)
Evidence: `CLOUD-AUDIT-REPORT.md` §7 (11 Dec 2026 re-audit)

ASSUMPTIONS I'M MAKING:
1. Curated catalogue stays a lite subset; generated catalogue remains the full schema source. No new resources beyond the 4 broken-ref targets.
2. `helpUrl` anchors for top-level arguments follow `#{argument}`; nested-child anchors are not guessed.
3. Live-offerings pickers needing new Rust host payloads (EBS type, GCP disk type) are deferred — no backend protocol change in V1.
4. Per-architecture default region (F) needs a settings UI; deferred, placement keeps current behaviour.
→ Proceeding on the user's "implement them" approval of the A–J list.

## Objective
Close the measurable gaps from audit §7: broken curated ref chains (F1), incomplete metadata/help links (§7.2), over-restrictive enum options (F4), missing cross-region diagnostics (§7.5), GCP zone resources having no region picker (§7.5), VMSS/live-offerings gaps (§7.6), version-string skew (§7.4), and catalogue-loading form state (§7.4).

## Commands
```
Build:       cd extensions/cloudforge/studio && pnpm run build
Test:        cd extensions/cloudforge/studio && pnpm test
Type check:  cd extensions/cloudforge/studio && pnpm check
```

## Project Structure
```
extensions/cloudforge/studio/src/cloudlab-core/catalog/{azure,aws,google}.ts  → curated resources
extensions/cloudforge/studio/src/cloudlab-core/catalog/index.ts               → provider pins
extensions/cloudforge/studio/src/diagnostics.ts                               → cross-region checks
extensions/cloudforge/studio/src/ResourceFields.tsx                           → region picker (GCP), VMSS sku offerings, loading hint
extensions/cloudforge/studio/src/regionDiagnostics.test.ts (new)              → diagnostics tests
```

## Code Style
Follow surrounding code: pure helpers in `*.ts`, UI in `*.tsx`, no new dependencies, smallest diff that fully works (Ponytail full).

## Testing Strategy
- New pure-logic tests for cross-region diagnostics (`regionDiagnostics.test.ts`).
- Existing suite must stay green: `pnpm test` (518 tests at spec time), `pnpm check` clean.
- Catalogue changes validated by re-running the §7 measurement script (coverage counts must not regress; broken curated refs → 0).

## Boundaries
- Always: run `pnpm test` + `pnpm check` before commit; keep generated-catalogue merge behaviour (`parents`/`inherit`/`container` from curated) intact.
- Ask first: backend protocol changes, new host payloads, Architecture model additions.
- Never: remove curated resources, weaken `refTypes`, guess nested help anchors, add dependencies.

## Success Criteria
1. `refTypes` to non-curated types = 0 (4 types curated: `azurerm_key_vault_key`, `azurerm_application_security_group`, `aws_kms_key`, `google_kms_crypto_key`).
2. `helpUrl` present on every top-level curated attribute; `tutorialUrl` (official AWS/GCP docs) on the primary name field of every AWS/GCP curated resource.
3. No `storage_account_type` options list omits ZRS/UltraSSD variants.
4. Cross-region diagnostics fire for Azure parent-location mismatch and GCP instance-zone vs subnet-region mismatch; silent when consistent/inherited.
5. GCP zone resources show a Region picker driving live zone offerings.
6. VMSS `sku` uses live Azure VM size offerings like VM `size`.
7. `index.ts` provider pins match generated schema captures (azurerm 5.14.0; AWS labelled 6.73.0 capture / 6.73.1 declared-unavailable).
8. Form shows a loading state (not the generic hint) while the provider index is not yet loaded.
9. `pnpm test` + `pnpm check` pass.

## Out of Scope (Deferred)
- Per-architecture default region setting (F) — needs settings UI.
- New Rust host payloads for EBS/GCP disk type pickers (I, partial).
- Block-parent `helpUrl`s (62) — nested anchor correctness needs generated-doc mapping.
- Workbench visual verification (J) — needs running app.
- Registry module palette — backend work.

## V2 — Registry comparison + curated Batch 2 (11 Dec 2026)

Status: implemented 11 Dec 2026 (user request: massive Terraform comparison + continue implementing resources/types/variations).

**Comparison method:** Terraform Registry API latest versions (azurerm 5.16.0, aws 6.75.0, google 8.12.0) vs local generated schema captures (5.14.0 / 6.73.0 / 8.10.0, 4,271 resources) vs curated catalogue. Full report: `docs/cloudforge/PROVIDER-COVERAGE-COMPARISON.md`.

**Key architectural fact:** the generated catalogue already implements every captured resource as a form (`providerForms.test.ts` proves all generated paths reach the form). Hand-curating all 4,271 types would duplicate the generator and drift. Curation therefore targets types with live code paths only.

**Batch 2 (35 types):** every type referenced by CloudForge code (diagnostics separate-rules, inline-rule conversion, live offerings, fixtures, knowledge rules) that lacked a curated definition — 14 Azure, 12 AWS, 9 GCP, listed in the comparison doc. modelled on generated schema attrs (non-readOnly, core fields), with `refTypes` only to curated types.

**Success criteria:** broken curated `refTypes` = 0; `parents`/`inherit`/`refAttr` valid; `pnpm test` + `pnpm check` pass.

**Deferred:** schema recapture at latest registry versions (pipeline run, not hand edits); IAM `*_iam_binding/member/policy` variant curation; policy-document family curation.
