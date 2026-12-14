# Studio inputs implementation plan

Codex coordinates CloudForge-Code and CloudForge-Backend. Preserve the existing single architecture model and guarded source boundary. [Approved specifications](../spec/capability-map.md#studio-inputs-and-form-refinement).

1. Forms can stand alone. Move visual placement to canvas actions, keep placement validation and history, then check narrow panes, focus and unchanged HCL.
2. Trace declarations from service resource values through host snapshots, live projections, reconciliation and focused saves. Reproduce variable-only roots and dirty editor cases. Cover conflicts, declarations, uses and reloads before enabling assignment writes.
3. Extend the canonical service contract with scoped assignment inventory, opt-in public literal read, reviewed single-name write or removal. Keep live buffers redacted. Rust validates declaration and assignment, rechecks source and file revisions, preserves untouched text and rejects unsafe inputs. Host refuses dirty targets and refreshes after save. Studio distinguishes preview, declaration and file targets. Check HCL, JSON, public key and conflict cases on disposable roots.
4. Protected inputs depend on declaration sync and can be tested independently of public files. Use the masked host prompt and scoped Rust storage with status, set and forget operations. Restrict resolution to the authorized child process. Check canaries, isolation, replacement and failure handling.
5. Run review combines the previous two sources. Bind review to current selection and revision, invalidate on changes and block missing or unsafe inputs. Verify with hosted round trips, engine checks where available, Studio tests, type check, build and rendered checks.

No automatic migration, packaging or changes to real user inputs. An unavailable backend capability must surface an explicit unavailable state.
