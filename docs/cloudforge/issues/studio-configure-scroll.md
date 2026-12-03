# Configure inspector stops scrolling after leaving the variable editor

Status `Resolved` in [Desktop PR #31](https://github.com/fXrazor/cloudforge-code/pull/31).

Owner area `Studio`

## Reproduction or evidence

Open the Studio inspector, select Variables, and open Add Azure region. Return to Resources and configure `vm-application`. At desktop base `4b3e056cc82`, the mounted but hidden variable editor gave the resource inspector `overflow-y: hidden`. Wheel input left the scroll position at zero despite the form extending past the panel. The focused resource workspace used the same hidden-editor selector.

## Follow-through

Commit `f76ea5f5ef5` on `codex/architecture-tabs-project-status` limits variable editor layout to the visible tab. A Chromium check reproduced the failure and then scrolled the resource form to its bottom. The focused workspace also restored scrolling when switching from Variables back to Connections.
