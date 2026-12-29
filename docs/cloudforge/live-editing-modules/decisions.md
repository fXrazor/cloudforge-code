# The 40 product decisions

Use these outcomes in place of the interview. Later refinements control where two answers overlap. Numbers refer to Dale’s questions and stay fixed across handoffs.

## Resource-first editor and ownership

| ID | Agreed outcome |
|---|---|
| 01 | Resource forms and templates remain the primary workflow. People can import their own local and Git modules. |
| 02 | Edit only inputs the module exposes. Explain internal values, their origin and the read-only boundary in the existing panel and larger configuration window, including Code. |
| 03 | Use a compact module card with the service icon and a summary. Expand on the infinite canvas into individual cards inside a subtle rounded violet frame. Views share the same underlying configuration. |
| 04 | One affected resource edits directly. Before a shared input changes, list affected resources and request confirmation. Keep intentional sharing across compatible locations and other fields. |
| 05 | Let people design with incomplete configuration. Explain provider constraints and suggest fixes. Never silently fix values. Confirmed errors and unavailable required checks prevent deployment. |
| 06 | Show conditional or unresolved resources with their controlling value and source. Reconcile matching plan results while preserving layout and manual placement. Distinguish unknown, off and planned deletion. |
| 07 | Reuse proven controls first. Generate additional controls from understood input types using the same styling. Never infer write access from a name. |
| 08 | Preserve expressions, prefixes, variables and references. Edit safely exposed components and update resolved previews. Protect fixed or ambiguous parts. |
| 09 | Add or remove instances only via supported input collections. Preserve keys, identities and unrelated values. Explain potential removals. |
| 10 | Use the bundled library for resource and module icons. Preserve overrides. Verify service identity including AzAPI. Use neutral fallbacks for unknown types and mixed modules. |

## Module lifecycle

| ID | Agreed outcome |
|---|---|
| 11 | Review upgrades before changing a pin. Show renamed or removed inputs, incompatible values, outputs and dependants. Reinspect changed local source without rewriting the caller. |
| 12 | Keep unavailable modules visible with known references, marked stale information and a reconnect action. Preserve code, allow unaffected editing and require the necessary checks before deployment. |
| 13 | One import and preview window from the library, Quick add and canvas context menu. Preserve the resource library and avoid promotional banners. Recognise existing project calls without reimport. |
| 14 | A compact project module library groups sources and versions with expandable instances. Drag to add, locate on the canvas, duplicate configuration with a distinct address and preserve shared references. |
| 15 | Suggest compatible resource, module, variable and local references in both directions. Check scope, types, constraints and cycles. New links require approval. Retain existing references. |

## Live editing takes priority

| ID | Agreed outcome |
|---|---|
| 16 | Preserve original Terraform, comments, unsupported constructs and file boundaries. Coordinate one logical Undo/Redo sequence per architecture across surfaces. Keep presentation changes separate. |
| 17 | Fix save detection and live editing first. Use existing Workbench document, Save, Auto Save, recovery and history capabilities. Saved versions support recovery. They cannot substitute for unsaved Undo. |
| 18 | Reflect ordinary values immediately. Validate partial IPs, expressions and blocks quietly. Preserve incomplete code and the last valid canvas, then reconcile without saving. No new persistent indicator or debug UI. |
| 19 | Combine provably independent edits. Retain both overlapping drafts until the user resolves them. Do not lock the entire architecture. |
| 20 | Reuse the differences window for genuine conflicts and voluntary review. Ordinary Save flows directly. Retain guarded checks and the existing sensitive-data protections. |
| 21 | Keep existing files, use reliable conventions for new blocks and fall back to the project default. Offer Organise files manually from the panel and existing menu. Suggest once per project. Never move Terraform between files because a card moved. |
| 22 | Newly added resources immediately produce syntactically valid declarations containing known values. Missing provider requirements can be saved and completed later. Never invent credentials, names of dependencies or addresses. |

## Sketches and projects

These remain agreed requirements. Exercise current behaviour for isolation and data loss now. Schedule broader implementation separately after the editing and module work.

| ID | Agreed outcome |
|---|---|
| 23 | Start untitled with live Terraform. Save into a project when ready, retaining configuration, layout and Undo. Prompt for a project only when the requested operation needs one. |
| 24 | Name project and architecture independently in one step. Keep the sketch name, suggest Main if unnamed and leave existing projects unchanged. |
| 25 | Independent Workbench tabs for architectures and sketches, each with editing state, recovery, layout and history. Reopen focuses an existing tab. |
| 26 | One project per window. Untitled tabs have no inherited project status, secrets or deployment targets. Transfer to the intended window, retaining the original until destination confirmation. |
| 27 | Analyse dependencies before transfer. Preserve compatible configuration, review missing or conflicting dependencies and never silently move secrets, state or deployed ownership. Defer wider workspace and Windows context-menu work. |

## Forms, components and release policy

| ID | Agreed outcome |
|---|---|
| 28 | Audit existing forms, blocks, validation, expressions and module mappings before product changes. Use the five provider indexes and inspect indirect types. |
| 29 | Keep one unified form. Combine only controls proven to write the same value. Keep name expressions, display overrides and Terraform identifiers distinct. Collapse metadata. |
| 30 | Use existing nested blocks, validation, help, spacing and Value / Variable / Reference controls in both editors. Preserve maps, lists, objects, sets and unsupported expressions. |
| 31 | Show inherited defaults without emitting them. Keep explicit values even when equal to a default. Support unset, yes, no, empty and explicit null where meaningful. Search collapsed optional fields. |
| 32 | Retire the standalone public page, activity bar, large promotions, mixed results and separate form styling. Keep imports, existing references, release metadata needed for compatibility and useful parsing and search. |
| 33 | Retain useful reviewed components in a distinct section within each provider tab. Audit all 136. Keep discovery dormant. This refines decision 32. |
| 34 | Select a child card to edit its exposed configuration through existing resource forms. Write only the verified caller input. No duplicate Terraform resource blocks. |
| 35 | Audit all candidates and prove the workflow with five representative releases plus unfamiliar local and Git modules before expanding. Existing forms must pass regression checks. |
| 36 | Offer verified optional starting configurations for specific releases. Preserve the publisher’s original defaults. Extra resources require selection. No mandatory wizard. |
| 37 | Offer compatible existing resources only if supported. Explicitly distinguish owned, reused, required, conditional and optional resources before insertion. |
| 38 | Show affected dependants before removal. Preserve external resources, module sources and other instances. One-step Undo. Simple new unconnected removals need no extra confirmation. |
| 39 | Use the existing credential and sensitive-value controls. Protect previews, diagnostics, drafts, exports, history and recovery. Do not resolve secrets into plaintext. |
| 40 | Public inclusion requires demonstrable value above native controls and passing compatibility, maintenance, licence, source and security checks. Personal imports remain independent. |

**Standing limits.** Agents may suggest reviewed outside sources with attribution. They cannot insert remote modules. Only reviewed releases from Azure Verified Modules, terraform-aws-modules and terraform-google-modules are eligible, plus individual inspected Entra releases. No third-party publisher inherits blanket approval. No prices on the canvas or forms. No automatic publication.
