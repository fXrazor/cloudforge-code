# Project architecture tabs and diagnostics

Status `Resolved` in [Desktop PR #31](https://github.com/fXrazor/cloudforge-code/pull/31).

Owner area `Desktop extension`

## Behaviour

Choosing another architecture in the Project sidebar reused the existing canvas tab. Project Status showed a single set of counts with no status for the other architectures, and the Architecture and Template Library tabs lacked distinct branded icons.

## Reproduction or evidence

Open a project with two or more architectures. Choose the second architecture in the Project tree and observe the original canvas tab change identity. At desktop base `4b3e056cc82`, one panel handled all architectures and Project Status accepted only the selected graph.

## Follow-through

Commit `fa803149925` on `codex/architecture-tabs-project-status` opens or reveals one tab per architecture, retains tab drafts and viewport state, and marks diagnostics as current, last read, or pending for every architecture. The active graph and Terraform State follow the selected architecture. Architecture and Gallery use the CloudForge F, and Template Library uses T. See the [handoff](../../../HANDOFF.md#architecture-tabs-project-status-and-configure) for verification.
