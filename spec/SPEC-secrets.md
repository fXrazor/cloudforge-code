# Protected Terraform inputs — V1

Approved by the user on 13 December 2026. [Shared commands, conventions and boundaries](capability-map.md#studio-inputs-and-form-refinement) apply.

## Objective

Let a user bind a secret to a declared input without putting its value in the architecture. The existing Sensitive checkbox controls presentation and declaration metadata. It does not provide storage.

## Acceptance

- Choose Protected input before entry. Use a masked, write-only trusted host prompt. Do not accept plaintext into the canvas webview. Show only the variable name, scope and Missing or Stored status. For a new secret require a sensitive declaration with no default. Explain how to remove an existing literal independently.
- Rust owns per-user protected storage scoped to project, architecture, environment and variable identity. Support set, replace and confirmed forget. Cancel leaves the prior binding intact. Rename or scope changes require explicit rebinding. A missing or unavailable store fails closed.
- Resolve only for the authorized run. No plaintext in arguments, webview messages, source, tfvars, exports, clipboard actions, snapshots, diagnostics, logs or undo. Keep provider account credentials separate. Explain that Terraform may retain sensitive data in plan or state. Do not promise that masking prevents this.
- Never downgrade to public input automatically. Forgetting a binding leaves the declaration and references intact. Block conflicting literal assignments and point to the file without showing its value.

## Evidence required

Test isolation across users and roots, cancellation, rotation, deletion, storage failure, run failure and process cleanup. Trace synthetic canaries through persisted and user-visible outputs, including errors and crash recovery. Defer shared vault integrations and private key storage.
