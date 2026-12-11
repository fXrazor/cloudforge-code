# CF-SDK-001: Cloud SDK discovery and handoff

**Status:** Public-safe product summary, updated 3 December 2026. The owner accepted product and Backend specification drafts as a requirements baseline and approved the integrated roadmap with blockers open. This page is a planning handoff, not an architecture or security approval, SDK selection, implementation plan authorization or claim of shipped capability.

## Approval gates

| Gate | Status |
|---|---|
| A — Existing architecture | Source-based discovery is accepted as a bounded baseline. Graphify remains outstanding; the Graphify-dependent gate is not complete. |
| B — SDK and authentication | Open. Azure CLI browser sign-in is the initial direction, not an approved SDK or complete authentication design. |
| C — Data model and IPC | Open. The canonical contract and integration details remain subject to review. |
| D — Resource UX | Open. Product requirements are a baseline; detailed UX and accessibility decisions remain to be reviewed. |
| E — Security and permissions | Open. The security model and enforcement evidence are not approved by the requirements baseline. |
| F — Integrated roadmap | Approved as planning direction with blockers open. The combined cross-workstream task graph still requires owner verification. |
| G — Begin application development | **Not authorized.** Roadmap or requirements approval does not grant implementation permission. |

## Approved product direction

The proposed product direction preserves manual entry and offline design, begins with Azure public cloud on Windows, and keeps cloud offerings, restrictions, quota and eventual deployment capacity distinct. Live cloud access must fail closed until caller and workspace trust is verified and requires an explicit user action. Private discovery is excluded from local and remote AI; the only SDK-related exception is the VM size explicitly selected in the architecture. Private results are session-only by default. Encrypted offline retention is optional and separately gated; disconnect or access revocation deletes CloudForge-owned private cache, not provider CLI-owned files, and does not guarantee physical erasure.

Remote-state bootstrap-project review/generation, state inspection, SDK backend creation, initialization and migration are separate workflows requiring their own approvals. The separate Terraform/OpenTofu workspace and agent/learning handoffs remain authoritative for their existing work and are not replaced here.

## Evidence and implementation status

The Code-side discovery is a snapshot from Code commit [`87609c50c652ad9227a76af44389dd6e8267cdc7`](https://github.com/fXrazor/cloudforge-code/tree/87609c50c652ad9227a76af44389dd6e8267cdc7). It found existing account/region selection and Terraform provider-schema workflows, but did not establish a live VM/SKU, image, disk, quota or inventory capability. Refresh evidence against the current Code and Backend revisions before assigning work.

Official provider documentation and package research are research inputs only. They do not mean a provider adapter, account-scoped catalogue, cache, security control or SDK is implemented. No SDK or provider dependency has been selected. Do not treat offering data as a guarantee of deployment capacity.

The public-safe Code discovery snapshot is [multi-cloud discovery](../multicloud-sdk-discovery.md). The detailed cross-repository task and contract reconciliation is maintained in the private Backend dossier; consult its public-safe entry before following private material:

- [Backend public-safe entry](https://github.com/fXrazor/cloudforge-backend/blob/main/docs/cloudforge/cloud-sdk/public-entry.md)
- [Backend canonical dossier — private; for authorized readers](https://github.com/fXrazor/cloudforge-backend/blob/main/docs/cloudforge/cloud-sdk/README.md)
- [Backend Code/Backend task reconciliation — private; for authorized readers](https://github.com/fXrazor/cloudforge-backend/blob/main/docs/cloudforge/cloud-sdk/cf-sdk-cross-workstream-reconciliation.md)
- [Backend dossier snapshot at merge `be2e5ee`](https://github.com/fXrazor/cloudforge-backend/blob/be2e5ee6b8448912e9e63364ada1d13198284851/docs/cloudforge/cloud-sdk/README.md)

The Backend dossier is the canonical home for private service/security evidence and its integrated task crosswalk. This public repository intentionally does not copy private source analysis, permission research or threat details.

## Next step

The named integration owner must verify the combined task graph and paired source revisions. Resolve the relevant B–E blockers and obtain explicit Gate G authorization before any application implementation. Image, disk, AWS, Google Cloud, quota, naming, brownfield and remote-state work remain separately scoped and gated.
