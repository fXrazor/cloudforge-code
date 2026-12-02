# Studio template containment and Terraform editor

## Template containment

Creating an architecture from a template or adding it to an open architecture should display the package's visual hierarchy, including subnet workloads and authored groupings such as Kubernetes namespaces. The same hierarchy should survive refresh and reopening. Address remaps must keep a second copy's children with its own containers and leave existing content in place.

Use the existing Design canvas and Terraform model. Package dimensions can declare a visual box. Repack resource-only layouts when their boxes or labels violate containment or overlap. Keep authored coordinates when they fit and retain drawing layouts with their annotations. For templates without positions, use the same automatic layout rules for new resources as on first open. The arrange command remains available for already-open diagrams.

## Terraform editor

The first visible text is the selected resource's HCL. Keep the plain editor available during a cold load or editor failure, and warm the shared HCL editor assets during Studio idle time. Project the selected resource and resolve its references without rebuilding every resource's editable configuration. Prepare provider checks when the Terraform pane is visible.

## Acceptance

- Audit every local built-in and official catalogue layout for address matching, parent resolution, and geometry. Exercise the AKS Baseline hierarchy on create, duplicate insertion, and reopen.
- Verify that visual containment leaves Terraform inheritance and generated HCL intact, and that layouts with explicit root positions remain supported.
- Compare repeated isolated Chromium measurements of editor readiness and timed projections for 141 and 2,000 resources. Verify current HCL on resource changes and fallback editing during a cold or failed load.

## PR review notes

**Summary.** Preserve template visual parents and container dimensions through import, refresh, and reopening. Use the existing canvas arranger when authored resource positions collide. Load selected Terraform code on demand and warm the shared editor after Studio starts.

**Review.** Open the local AKS Baseline preview, inspect the Bastion, Firewall, and Gateway subnets in the hub network, then double-click a resource to open Terraform. Existing diagrams saved before the fix can use **Arrange diagram** to infer subnet membership from the graph.

**Evidence.** The template audit used the current 30 built-in and 30 official catalogue sources, scanned their HCL into graph fixtures, and applied each package layout through Studio. All 979 authored parents resolved and the audit found zero out-of-bounds children or sibling overlaps. A Chromium run verified two AKS Baseline copies, stable existing positions, reopening with renumbered graph nodes, and editing and discarding a draft in the fallback editor.

| Measurement | Before | After |
| --- | ---: | ---: |
| Median click to first visible HCL | 151 ms | 118 ms |
| Median click to syntax-highlighted HCL | 749 ms | 373 ms |
| Median selected-resource projection with 141 resources | 1.272 ms | 0.022 ms |
| Median selected-resource projection with 2,000 resources | 17.241 ms | 0.019 ms |

The browser timings use five isolated Chromium contexts per production preview build and the same AKS fixture. The projection timings use 400 samples per size and build against the same architecture, with equality checks against the previous HCL output. Runtime evidence comes from local browser fixtures. A packaged Windows build with a live service remains to be verified.
