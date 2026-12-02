# Studio region inputs, namespace containment, and minimap

## Scope

- Create an Azure region input from the Variables panel using the provider's region code. Offer one undoable action to bind the chosen region to compatible selected resources. Show the affected resources before binding. Store the input as an ordinary Terraform string variable and keep it editable in Variables.
- Render Kubernetes namespaces as containers. Place namespaced workloads inside a namespace when their Terraform metadata identifies one unambiguously in the same provider configuration. Keep provider inputs and Terraform references intact and respect existing canvas placement overrides.
- Show frame and container boundaries as unfilled outlines in the minimap. Give resources screen-sized markers so their locations remain visible as the diagram grows. Preserve minimap panning, zooming, and viewport indication.

## Verification

Exercise region HCL and undo, namespace reference and literal matching, and minimap hierarchy in Studio. Use the existing Node tests, TypeScript check, and Chromium preview.
