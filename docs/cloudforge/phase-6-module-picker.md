# Phase 6 module picker review

**Keep personal import working.** Review the older module screens before retiring any more UI. This is a design direction for Q3 in [the phased plan](https://github.com/fXrazor/cloudforge-code/pull/191). It does not enable discovery, publish releases or change the resource library.

## What already works in the source

| Existing part under extensions/cloudforge | Reuse to check |
| --- | --- |
| `studio/src/ResourceCatalogue.tsx`, `QuickAdd.tsx`, `DesignCanvas.tsx` | Keep the import actions and provider context. Put one compact Modules tile beside the other library tools. Preserve the normal resource results. |
| `src/modules/library.ts`, `studio/src/moduleLibrary.tsx` | The collapsed Workbench view already lists personal sources. Its command opens an editor tab and supports remembering a source, inserting into Terraform and sending to the canvas. Exercise all destinations before changing navigation. |
| `studio/src/ModuleImport.tsx` | Both hosts use this dialog for a local path or pinned Git reference. Keep the preview and focus return. Distinguish a source preview from verified module inspection. |
| `studio/src/readyModules.ts` | Check provider filtering, exact matches, semantic result ordering and sorting by name or number of required inputs. Restrict public results to reviewed releases before ranking. Preserve recognition of older pins, including releases excluded from search. |
| `studio/src/ModuleFields.tsx`, `LocalModuleFields.tsx` | Keep inspection and editing separate from browsing. Preserve shared controls, guarded inputs, read-only child source and shared-input approval. |

## Proposed experience

Open one larger picker from the tile, Quick add or the existing Workbench command. Reuse the existing violet module mark and a visible text label. In the Workbench the same content can fill its editor tab. Keep the current provider selected. Start with project modules and saved sources. Keep **Import from Git or local folder** available even with an empty catalogue.

For qualified releases within each provider, offer search by purpose and filters for resource type and publisher. Use a sortable table with name, plain description, publisher, pinned version and licence. Selecting a row shows the resources it can create, required inputs, outputs and where the code comes from. Distinguish optional resources from confirmed ones. Let users review the destination before adding anything.

For example, filtering Azure by virtual machine should show which reviewed packages can also create network interfaces and disks. After adding one, use a rounded, expandable group with the VM icon, a module indicator and any manual icon override. Keep the underlying Terraform call intact.

## Before retiring a surface

- Compare the old and proposed routes side by side. Retain the old route until the replacement supports its tasks. Remove only proven duplicates.
- Test keyboard navigation, focus return, narrow windows, both themes, no results and clearing filters. Avoid a second persistent activity bar entry.
- Verify personal imports, older projects, missing sources, add to canvas, insert into an open file, save, reopen and Undo. Confirm no edits to child source.
- Keep publication separate from UI review. The 136 candidates still need individual qualification. No live registry scraping, automatic imports or changes to agent permissions.
