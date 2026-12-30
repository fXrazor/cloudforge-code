# CloudForge Policy Pack: FinOps Cost Guardrails
# Advises on missing cost-allocation tags and high-spend SKUs before deployment.
package pack_finops_guardrails

import rego.v1

written contains resource if {
	some resource in input.resource_changes
	resource.mode == "managed"
	some action in resource.change.actions
	action in {"create", "update"}
}

cost_tags := ["owner", "environment", "cost_center"]

warn contains msg if {
	some r in written
	tags := object.get(r.change.after, "tags", object.get(r.change.after, "labels", null))
	is_object(tags)
	missing := [t | some t in cost_tags; not tags[t]]
	count(missing) > 0
	msg := sprintf("%s is missing FinOps cost-allocation tags: %s.", [r.address, concat(", ", missing)])
}

warn contains msg if {
	some r in written
	r.type in {"azurerm_linux_virtual_machine", "azurerm_windows_virtual_machine"}
	size := lower(object.get(r.change.after, "size", ""))
	regex.match(`standard_[a-z]+(32|48|64|96|128)`, size)
	msg := sprintf("%s uses a very large VM SKU (%s); confirm right-sizing before deploy (FinOps).", [r.address, size])
}

warn contains msg if {
	some r in written
	r.type == "aws_instance"
	itype := lower(object.get(r.change.after, "instance_type", ""))
	regex.match(`\.(8|12|16|24|32|48)xlarge$`, itype)
	msg := sprintf("%s uses a very large instance type (%s); confirm right-sizing before deploy (FinOps).", [r.address, itype])
}
