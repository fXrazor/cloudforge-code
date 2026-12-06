# Form Build Terraform

Every resource form in Studio is checked against Terraform and the pinned provider versions
(azurerm 5.14.0, aws 6.73.0, google 8.10.0; 4,271 resource types).

## What is checked

| Layer | Where | Runs |
| --- | --- | --- |
| Local form check | `src/formBuildTerraform.ts` + `.test.ts` | every `npm test` |
| Provider check | `scripts/form-build-terraform.ts` (OpenTofu `init -backend=false` + `validate -json`) | on a PC with OpenTofu, at each provider upgrade |
| Pick-one rules | `src/providerRules.ts`, data in `src/providerRules.data.ts` | learnt with `--learn-rules`, enforced in the form |
| Schema upgrade diff | `scripts/provider-schema-diff.ts` (`src/providerSchemaDiff.ts`) | at each provider upgrade |

Each form is built the way a palette click builds it (the provider-schema form is loaded first, required
blocks are added), filled the way a user would, and turned into Terraform. Unit tests fail when a form
writes `""`, leaves a required field or block unflagged, loses a required value, or still has errors
when filled. The provider check never signs in, plans or applies.

## Status (6 Dec 2026 ~02:00, PR cloudforge-code#41, rules a91c7ea7)

- 0 form-structure problems on all three providers (required arguments, required blocks, pick-one and set-together groups).
- Passing validate: Azure 649/1109, AWS 1424/1766, Google 1286/1396 = 3,359/4,271 (1,123 at the first run).
- Rules learnt and converged: Azure 1,237, AWS 640, Google 113. aws 6.73.0 panics on bad DynamoDB index key_type/attribute_type: seeded by hand.
- Left: name and format patterns (the regex is in the message, learnable), AWS required blocks inside set blocks
  (`[Value({...})]` paths), AWS "One (and only one) of [...] must be configured" wording, Key Vault URL ids,
  deprecated resources and arguments (hide or mark: Dale to decide). The rest are the check's own stand-in values.

## Provider upgrade runbook (when a provider schema changes)

Nothing upgrades silently: the pinned version stays until every step passes.

1. Capture the new schema: `node scripts/capture-provider-schemas.mjs --engine <tofu> --provider azurerm@<new>`.
2. Regenerate the provider forms with `scripts/import-provider-forms.mjs` into a scratch copy.
3. Diff: `node scripts/provider-schema-diff.ts --old assets/provider-forms/azurerm/resources.json --new <scratch>/azurerm/resources.json --out upgrade-report.md`.
   Breaking changes come first: removed types and arguments, now read-only, type changes, new required
   arguments and blocks.
4. Bump the pinned version, then run `node scripts/form-build-terraform.ts --engine <tofu> --provider azure --learn-rules`
   until it reports no new pick-one groups and no form-structure problems.
5. `npm test` (local form check) must pass.
6. Saved projects: arguments listed as removed or read-only in step 3 are shown as issues on the resource
   (planned: a "Provider upgrade" card offering to drop or move each value; never automatic).
7. Commit the new forms, rules and both reports together, and note the upgrade in HANDOFF.md.
