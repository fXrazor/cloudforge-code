# CF-SDK-001: Code-side discovery snapshot

**Status:** Public-safe source discovery, not an implementation or security assessment. The owner accepted this source review as a bounded baseline; Graphify remains outstanding, so Gate A is not complete. The current approval status is maintained in [the Cloud SDK handoff](cloud-sdk/README.md).

## Evidence boundary

This snapshot records Code-side source evidence reviewed at commit [`87609c50c652ad9227a76af44389dd6e8267cdc7`](https://github.com/fXrazor/cloudforge-code/tree/87609c50c652ad9227a76af44389dd6e8267cdc7). It is not a claim about later Code revisions, an installed product, or live provider behavior. The adjacent Backend owns its own source and service/security evidence; this public document does not reproduce it.

## Observed Code-side capabilities

| Area | Evidence at the reviewed Code revision | Boundary |
|---|---|---|
| Cloud account selection | Provider account models and Cloud Connections UI are present in [`model.ts`](https://github.com/fXrazor/cloudforge-code/blob/87609c50c652ad9227a76af44389dd6e8267/extensions/cloudforge/src/sidePanel/model.ts#L157-L205) and [`sidePanel.ts`](https://github.com/fXrazor/cloudforge-code/blob/87609c50c652ad9227a76af44389dd6e8267/extensions/cloudforge/src/sidePanel/sidePanel.ts#L543-L570). | This is not a live VM configuration picker or proof of a provider API operation. |
| Region selection | The Code contract describes source and freshness in [`protocol.ts`](https://github.com/fXrazor/cloudforge-code/blob/87609c50c652ad9227a76af44389dd6e8267/extensions/cloudforge/src/canvas/protocol.ts#L182-L195); the extension consumes region results in [`extension.ts`](https://github.com/fXrazor/cloudforge-code/blob/87609c50c652ad9227a76af44389dd6e8267/extensions/cloudforge/src/extension.ts#L938-L951). | Region evidence does not establish VM offerings, restrictions, quota or capacity. |
| IaC schemas and provider packages | Code contains lock-aware provider schema selection in [`lockedCatalogue.ts`](https://github.com/fXrazor/cloudforge-code/blob/87609c50c652ad9227a76af44389dd6e8267/extensions/cloudforge/src/canvas/lockedCatalogue.ts#L7-L18) and provider mirror management in [`manager.ts`](https://github.com/fXrazor/cloudforge-code/blob/87609c50c652ad9227a76af44389dd6e8267/extensions/cloudforge/src/providerMirror/manager.ts#L165-L205). | Terraform provider schemas and binaries are distinct from cloud SDKs, account inventory and availability. |
| Terraform/OpenTofu lifecycle | Existing Code paths provide validation and plan/review workflows. | Discovery is not a replacement lifecycle engine and does not authorize implicit initialization, planning, apply, import or state changes. |
| Cost | Existing plan review represents unsupported prices as unknown in [`planReview.ts`](https://github.com/fXrazor/cloudforge-code/blob/87609c50c652ad9227a76af44389dd6e8267cdc7/extensions/cloudforge/src/canvas/planReview.ts#L94-L116). | This discovery did not establish an authoritative live multi-cloud pricing interface. |

No live VM/SKU, image, disk, quota or general cloud inventory flow was established in the inspected Code paths. The current feature status must be refreshed from the source before implementation decisions.

## Direction and unresolved decisions

The approved requirements baseline proposes a contextual, accessible resource picker, manual and offline authoring, explicit live checks, clear provenance and preservation of authored configuration. The initial direction is Azure public cloud on Windows. SDKs, exact provider operations, identities, permissions, cache implementation and detailed UX are not selected here; see [the current gate status](cloud-sdk/README.md).

Provider documentation and package research are evidence to assess, not shipped capability. Offerings, restrictions, quota and eventual deployment capacity are different facts; none guarantees a successful deployment. Private service/security findings and the authoritative task crosswalk remain in the private Backend dossier, linked from the [public-safe entry](https://github.com/fXrazor/cloudforge-backend/blob/main/docs/cloudforge/cloud-sdk/public-entry.md).

Graphify was not available in the reviewed worktrees and was not installed or run. The review was source-based only. No application changes, dependency installation, cloud operations, Terraform/OpenTofu operations, tests or builds were performed for this discovery.
