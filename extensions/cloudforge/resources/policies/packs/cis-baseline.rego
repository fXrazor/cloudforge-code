# CloudForge Policy Pack: CIS Cloud Security Baseline
# Enforces core CIS Foundations controls across Azure, AWS, and Google Cloud.
package pack_cis_baseline

import rego.v1

written contains resource if {
	some resource in input.resource_changes
	resource.mode == "managed"
	some action in resource.change.actions
	action in {"create", "update"}
}

deny contains msg if {
	some r in written
	r.type == "azurerm_storage_account"
	object.get(r.change.after, "https_traffic_only_enabled", true) == false
	msg := sprintf("%s disables HTTPS-only traffic (CIS Azure Storage).", [r.address])
}

deny contains msg if {
	some r in written
	r.type in {"azurerm_storage_account", "azurerm_redis_cache"}
	tls := object.get(r.change.after, "min_tls_version", "TLS1_2")
	tls in {"TLS1_0", "TLS1_1"}
	msg := sprintf("%s uses legacy %s instead of TLS1_2 (CIS).", [r.address, tls])
}

deny contains msg if {
	some r in written
	r.type == "azurerm_key_vault"
	object.get(r.change.after, "purge_protection_enabled", false) == false
	msg := sprintf("%s does not enable purge_protection_enabled (CIS Azure Key Vault).", [r.address])
}

deny contains msg if {
	some r in written
	r.type == "google_storage_bucket"
	object.get(r.change.after, "uniform_bucket_level_access", false) == false
	msg := sprintf("%s does not enable uniform_bucket_level_access (CIS GCP Storage).", [r.address])
}

deny contains msg if {
	some r in written
	r.type == "aws_ebs_volume"
	object.get(r.change.after, "encrypted", false) == false
	msg := sprintf("%s is an unencrypted EBS volume (CIS AWS).", [r.address])
}

deny contains msg if {
	some r in written
	r.type == "aws_db_instance"
	object.get(r.change.after, "storage_encrypted", false) == false
	msg := sprintf("%s does not enable storage_encrypted (CIS AWS RDS).", [r.address])
}
