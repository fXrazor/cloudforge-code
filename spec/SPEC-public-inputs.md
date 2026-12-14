# Public values and SSH public keys — V1

Approved by the user on 13 December 2026. [Shared commands, conventions and boundaries](capability-map.md#studio-inputs-and-form-refinement) apply.

## Objective

Distinguish a declaration default, a public assignment and a temporary preview. VariableConfigurator.tsx currently offers a draft override. projectFiles.ts compares declarations only. liveProjection.ts deliberately redacts assignment files.

## Acceptance

- Choose the destination before typing. Show the declaration file, selected assignment file or Preview only beside the action. Default to no file write until the user selects a destination. Show whether the selected run includes that file.
- For region, review a declaration in variables.tf, a reference `var.region` and a separate assignment `region = "uksouth"` in terraform.tfvars. Editing that assignment leaves the default intact. Clearing removes only that assignment. Show the resulting fallback or Unknown.
- Show file and input names for existing assignments through a reviewed service contract. Reveal only explicitly approved public values. No bulk file payloads. Block sensitive, ephemeral, secret-like, unknown or unsupported values from public editing. Preserve other entries and comments. Treat unsupported formats as read-only with a reason.
- Support typed strings, numbers, booleans and compatible collections. Preserve false, zero, empty strings and literal interpolation markers. Reject invalid types. Review exact file changes before writing. On dirty buffers, stale revisions or partial failure, identify unsaved changes and retain the draft without overwriting files.
- Offer Paste SSH public key on compatible text inputs. Validate a single supported OpenSSH public key, show algorithm and fingerprint, and allow replacing or removing it. Reject private material before preview, persistence or telemetry. Provider credentials stay in Connections.

## Evidence required

Test typed round trips, custom and automatic files, existing HCL and JSON, conflicting assignments, incorrect roots, invalid keys and synthetic redaction canaries. Reopen after a reviewed write and verify the assignment in code and Studio. Defer key generation and private key import.
