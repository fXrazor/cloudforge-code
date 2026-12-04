# Studio canvas drops must update Terraform container fields and reject nested Azure resource groups

Reported on Windows in CloudForge Studio with a Terraform architecture. Reproduce in the Design canvas with two `azurerm_resource_group` resources and a compatible Azure resource.

1. Drop the compatible resource into a resource group and reopen its form. Check **Inheritance container**, **Visual container**, and the generated Terraform resource group reference.
2. Repeat with an imported VNet drawn under a resource group. A VM placed in the VNet should show the VNet as its visual container and the compatible resource group as its inheritance container. This visual move should not create a VM-to-VNet Terraform reference.
3. Drag one Azure resource group over the other. The target should show a red outline and explain that Azure resource groups cannot be nested. Releasing the pointer should reject the move.

The reported form values could remain empty or stale. Source review found that visual placement did not check visual ancestors for a compatible Terraform parent, permitted resource-group nesting, and dropped the invalid target ID on release.

The local patch has model coverage for the imported hierarchy, generated HCL, and rejected nesting. Edge production preview verified both selectors after moving a log workspace into a resource group and the warning, red outline, and unchanged position for a rejected group drop. The installed desktop app is still to be checked.
