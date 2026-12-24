# Company rules. CloudForge checks every plan against them, and a plan that breaks one cannot be
# deployed. The settings are in company.json: an empty list or false turns a rule off.
#
# To add a rule, write another "deny contains message if { ... }" here or in a new .rego file in this
# folder. A rule named "warn" only shows a warning. The language: https://www.openpolicyagent.org/docs
package main

import rego.v1

settings := data.company

written contains resource if {
	some resource in input.resource_changes
	resource.mode == "managed"
	some action in resource.change.actions
	action in {"create", "update"}
}

# Regions

deny contains message if {
	count(settings.allowed_regions) > 0
	some resource in written
	some key in ["location", "region", "zone"]
	region := plain(resource.change.after[key])
	region != ""
	not allowed_region(region)
	message := sprintf("%s is in %s. Allowed regions: %s.", [resource.address, region, concat(", ", settings.allowed_regions)])
}

plain(name) := lower(replace(name, " ", ""))

allowed_region("global") := true

allowed_region(region) if region in {plain(name) | some name in settings.allowed_regions}

# A Google Cloud zone, such as europe-west2-a, belongs to its region.
allowed_region(region) if {
	some name in settings.allowed_regions
	regex.match(`^-[a-z]$`, trim_prefix(region, plain(name)))
}

# Tags

deny contains message if {
	some resource in written
	present := tags(resource)
	missing := [name | some name in settings.required_tags; not present[name]]
	count(missing) > 0
	message := sprintf("%s has no value for: %s.", [resource.address, concat(", ", missing)])
}

# Only resources that can have tags. AWS adds the tags of the provider block in tags_all.
tags(resource) := object.union(object_or_empty(values, "tags"), object_or_empty(values, "tags_all")) if {
	values := resource.change.after
	"tags" in object.keys(values)
}

tags(resource) := object_or_empty(resource.change.after, "labels") if {
	startswith(resource.type, "google_")
	"labels" in object.keys(resource.change.after)
}

object_or_empty(values, key) := values[key] if is_object(values[key])

else := {}

# Machine sizes

machine_size := {
	"azurerm_linux_virtual_machine": "size",
	"azurerm_windows_virtual_machine": "size",
	"azurerm_linux_virtual_machine_scale_set": "sku",
	"azurerm_windows_virtual_machine_scale_set": "sku",
	"aws_instance": "instance_type",
	"google_compute_instance": "machine_type",
}

deny contains message if {
	count(settings.allowed_vm_sizes) > 0
	some resource in written
	size := resource.change.after[machine_size[resource.type]]
	not allowed_size(size)
	message := sprintf("%s has the size %s. Allowed sizes: %s.", [resource.address, size, concat(", ", settings.allowed_vm_sizes)])
}

allowed_size(size) if {
	some pattern in settings.allowed_vm_sizes
	glob.match(lower(pattern), [], lower(size))
}

# Storage that anybody can read

deny contains message if {
	settings.no_public_storage
	some resource in written
	public_storage(resource.type, resource.change.after)
	message := sprintf("%s lets anybody on the internet read the storage.", [resource.address])
}

public_storage("azurerm_storage_account", values) if values.allow_nested_items_to_be_public

public_storage("azurerm_storage_container", values) if values.container_access_type in {"blob", "container"}

public_storage("aws_s3_bucket_acl", values) if startswith(values.acl, "public-")

public_storage("aws_s3_bucket_public_access_block", values) if {
	some key in ["block_public_acls", "block_public_policy", "ignore_public_acls", "restrict_public_buckets"]
	values[key] == false
}

public_storage("google_storage_bucket_iam_member", values) if values.member in {"allUsers", "allAuthenticatedUsers"}

# Remote access from the whole internet (SSH 22, Remote Desktop 3389)

deny contains message if {
	settings.no_remote_access_from_internet
	some resource in written
	some ports in open_ports(resource.type, resource.change.after)
	some port in [22, 3389]
	covers(ports, port)
	message := sprintf("%s opens port %d to the whole internet.", [resource.address, port])
}

internet := {"*", "0.0.0.0/0", "::/0", "Internet", "Any"}

open_ports("azurerm_network_security_rule", values) := azure_ports(values)

open_ports("azurerm_network_security_group", values) := {ports | some rule in values.security_rule; some ports in azure_ports(rule)}

open_ports("aws_vpc_security_group_ingress_rule", values) := aws_ports(values) if {
	some key in ["cidr_ipv4", "cidr_ipv6"]
	values[key] in internet
}

open_ports("aws_security_group", values) := {ports |
	some rule in values.ingress
	some key in ["cidr_blocks", "ipv6_cidr_blocks"]
	some place in rule[key]
	place in internet
	some ports in aws_ports(rule)
}

open_ports("google_compute_firewall", values) := {ports |
	values.direction != "EGRESS"
	some place in values.source_ranges
	place in internet
	some allow in values.allow
	some ports in google_ports(allow)
}

azure_ports(rule) := {ports |
	rule.direction == "Inbound"
	rule.access == "Allow"
	some source in array.concat([rule.source_address_prefix], list(rule.source_address_prefixes))
	source in internet
	some ports in array.concat([rule.destination_port_range], list(rule.destination_port_ranges))
	ports != null
	ports != ""
}

aws_ports(rule) := {"*"} if rule.ip_protocol == "-1"

else := {"*"} if rule.protocol == "-1"

else := {sprintf("%d-%d", [rule.from_port, rule.to_port])}

google_ports(allow) := {ports | some ports in allow.ports} if count(allow.ports) > 0

else := {"*"} if lower(allow.protocol) in {"tcp", "all"}

else := set()

list(value) := value if is_array(value)

else := []

covers("*", _) := true

covers(ports, port) if {
	regex.match(`^[0-9]+(-[0-9]+)?$`, ports)
	ends := split(ports, "-")
	to_number(ends[0]) <= port
	to_number(ends[count(ends) - 1]) >= port
}

# Resources that must not be deleted, or built again, which deletes them first

deny contains message if {
	some resource in input.resource_changes
	"delete" in resource.change.actions
	some pattern in settings.never_delete
	glob.match(pattern, [], resource.type)
	message := sprintf("%s would be deleted, and what is stored in it is lost.", [resource.address])
}
