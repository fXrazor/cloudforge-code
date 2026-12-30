# CloudForge Policy Pack: SOC 2 Security & Data Protection
# Blocks public databases and static credentials; advises on logging and identity hygiene.
package pack_soc2_security

import rego.v1

written contains resource if {
	some resource in input.resource_changes
	resource.mode == "managed"
	some action in resource.change.actions
	action in {"create", "update"}
}

deny contains msg if {
	some r in written
	r.type == "aws_db_instance"
	object.get(r.change.after, "publicly_accessible", false) == true
	msg := sprintf("%s is publicly_accessible = true (SOC 2 data isolation).", [r.address])
}

deny contains msg if {
	some r in written
	r.type == "azurerm_mssql_server"
	object.get(r.change.after, "public_network_access_enabled", true) == true
	msg := sprintf("%s allows public_network_access_enabled (SOC 2 data isolation).", [r.address])
}

deny contains msg if {
	some r in written
	r.type == "google_sql_database_instance"
	some s in object.get(r.change.after, "settings", [])
	some ip in object.get(s, "ip_configuration", [])
	object.get(ip, "ipv4_enabled", false) == true
	msg := sprintf("%s enables a public IPv4 address (SOC 2 data isolation).", [r.address])
}

deny contains msg if {
	some r in written
	r.type in {"aws_iam_access_key", "google_service_account_key"}
	msg := sprintf("%s creates a long-lived static credential key; prefer managed identities or IAM roles (SOC 2).", [r.address])
}

warn contains msg if {
	some r in written
	r.type == "azurerm_key_vault"
	object.get(r.change.after, "rbac_authorization_enabled", false) == false
	msg := sprintf("%s uses legacy access policies; prefer rbac_authorization_enabled = true (SOC 2).", [r.address])
}
