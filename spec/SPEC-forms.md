# Resource forms — V1

Approved by the user on 13 December 2026. [Shared commands, conventions and boundaries](capability-map.md#studio-inputs-and-form-refinement) apply.

## Objective

Help a user configure a resource without accidentally changing its canvas position. ResourceFields.tsx currently places visual and inherited parents together before region and repeats required progress. Keep the existing workspace, theme and pane toggles.

## Acceptance

- Open Parameters on a VM. Show its name, region where applicable and required fields first. One completion count links to the first missing field. Keep the label, input, and relevant error together.
- Connections owns inheritance, attachment references and a short explanation of what each changes. Keep configured or invalid optional groups visible. Collapse empty advanced groups. Retain access to source and unsupported fields.
- Remove Visual container from Terraform forms. From the selected canvas resource, offer Move to container, including Canvas, via pointer and keyboard. Preserve placement validation and undo. Placement must leave HCL, references and inheritance unchanged.
- In Variables, put search and creation before secondary guidance. Keep source, type, usage count and status readable. Wrap long names and actions. Prioritize Edit over Delete. Return focus on cancel.

## Evidence required

Extend formTiers and placement tests. Verify empty, invalid and populated forms in both themes at 320, 480 and 900 px pane widths and 200% zoom. Tab order follows reading order. No clipped actions, horizontal form scrolling or focus hidden under footers. Compare HCL before and after moving a resource. No new permanent toolbar or renderer changes.

## Identity extension

The [approved identity modules](capability-map.md#independent-identity-providers-and-identity--access) extend the original scope. See [Identity & Access](../docs/cloudforge/identity-and-access.md) for provider activation, supported modes and ownership boundaries.
