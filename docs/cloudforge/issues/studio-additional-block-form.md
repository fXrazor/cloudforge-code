# Applied additional Terraform block contents are missing from the form

Status `Resolved` in [Desktop PR #31](https://github.com/fXrazor/cloudforge-code/pull/31).

Owner area `Studio`

## Reproduction or evidence

Open Terraform code for the sample virtual network, add a `dynamic "subnet"` block, and choose Apply, then Apply reviewed changes. Edit and apply the block again. At desktop base `4b3e056cc82`, the form reported the dynamic block path without displaying its changed contents.

## Follow-through

Commit `f76ea5f5ef5` on `codex/architecture-tabs-project-status` shows the current block HCL on demand under Additional configuration. Both Studio views read the applied architecture draft and its existing Undo history. Chromium verified a changed dynamic block in both views. The Studio regression test verifies applied edits, Undo and redaction of sensitive field names in the preview.
