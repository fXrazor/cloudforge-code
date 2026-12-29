# CloudForge · Live editing and reusable Terraform modules

**Start with saving.** Change a VM field, press Ctrl+S while the cursor is still there, close and reopen. The saved Terraform, Workbench, Studio Code and canvas must agree. Nobody should have to move a card to register an edit.

**Planning handoff for review.** Dale settled the product direction in decisions 1–40. Codex owns cross-repository integration. The proposed sequencing, task boundaries and checks below are for review before implementation. No product change, publication, deployment or catalogue expansion is part of this handoff.

## Start here

| Need | Read |
|---|---|
| Order, dependencies, stop conditions and risks | [Phased work plan](tasks/plan.md) |
| All 40 decisions, including deferred work | [Decision record](decisions.md) |
| What already exists and what to remove safely | [Audit and rollback](audit.md) |
| Which releases need review | [136-row audit register](release-audit.csv) |
| What to assign next, by repository and file | [Agent handoffs](tasks/todo.md) |
| How to demonstrate that a phase is safe | [Verification and test checklist](tests.md) |
| Proposed scope boundaries | [Capability map](spec/capability-map.md) |

## What changes for Dale

- **Build from resources first.** Keep existing templates, resource forms, nested blocks, the expanded editor and Value / Variable / Reference. Make a form edit or type Terraform, switch views immediately and save when ready.
- **Use one module experience.** A VM can appear as one compact component. Expand its rounded frame, select the NIC and use the familiar subnet selector. A verified edit changes the exposed input on the caller. Internal source stays protected.
- **Keep public components only where they save work.** Remove the dedicated public browser, oversized promotions and mixed results. After proof, show only qualifying components within each provider. Keep personal and local imports and recognise previously used releases even when hidden from discovery.
- **Defer project expansion.** Preserve sketch, tab and transfer decisions in the record. Protect those workflows during testing. Avoid broadening the first release into a project manager redesign.

## Evidence frozen for this plan

| Snapshot | Role |
|---|---|
| [Desktop main at 2655126](https://github.com/fXrazor/cloudforge-code/tree/2655126b3a4dd3a63c645d7153e30c6d41eec660) | Runtime baseline, 10 catalogue records, five native provider form indexes |
| [Service main at 4bb4fef](https://github.com/fXrazor/cloudforge-backend/tree/4bb4fef03bc43e31c6580eb4dac6a8530128879a) | Guarded service and [canonical protocol](https://github.com/fXrazor/cloudforge-backend/blob/4bb4fef03bc43e31c6580eb4dac6a8530128879a/docs/protocol/cloudforge-service-v1.md) |
| [Desktop #186 at 68aa657](https://github.com/fXrazor/cloudforge-code/blob/68aa657306a5588a876c9effe4bb896a838edf92/extensions/cloudforge/studio/src/moduleCatalogue.json) and [service #87 at 005e8da](https://github.com/fXrazor/cloudforge-backend/blob/005e8da452fdbb6a579f83ff565834fe3e986945/service/scripts/reviewed-modules.json) | Frozen evidence for 136 candidates, including the original 10. Leave both drafts unmerged. |
| [OpenTofu inventory run](https://github.com/fXrazor/cloudforge-backend/actions/runs/52541884028) | 15,029 address records. Discovery remains dormant. No live registry browsing or scraping. |

**Measured during planning.** All 136 addresses, versions, source commit strings and licences agree across the two candidate inventories. The ten main records retain the same interfaces in the draft. The register identifies 4,226 inputs, 1,442 outputs and 1,501 declared resource paths. No candidate has passed this new qualification process. These checks compare stored metadata. They do not verify upstream behaviour or reproduce the reported save problem.

**Next handoff.** Assign A1–A3 for read-only evidence. Show Dale the reproduction, form baseline and proposed exclusions before modifying the product. Preserve the [workspace plan](../terraform-workspace/plan.md) and the [earlier module library notes](../module-library.md) as historical context. Decisions 19–20 supersede the older blanket restriction on combining independent edits. Decisions 32–33 and 40 replace the old public browsing direction.
