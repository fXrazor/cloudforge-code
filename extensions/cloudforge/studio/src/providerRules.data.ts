/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// Pick-one rules learnt from `tofu validate`. Regenerate with:
//   node scripts/form-build-terraform.ts --engine <tofu> --provider <azure|aws|gcp> --learn-rules
// Hand-seeded entries came from the first provider run on 6 Dec 2026 and from errors seen in real deploys.
import type { ProviderRuleSet } from './providerRules.ts';

export const providerRuleData: readonly ProviderRuleSet[] = [
	{ provider: 'hashicorp/azurerm', version: '5.14.0', oneOf: {
		azurerm_api_management_certificate: [{ members: ['data', 'key_vault_secret_id'], exactly: true }],
		azurerm_automation_runbook: [{ members: ['content', 'draft', 'publish_content_link'], exactly: false }],
		azurerm_monitor_diagnostic_setting: [{ members: ['enabled_log', 'enabled_metric'], exactly: false }, { members: ['eventhub_authorization_rule_id', 'log_analytics_workspace_id', 'partner_solution_id', 'storage_account_id'], exactly: false }],
		azurerm_subnet: [{ members: ['address_prefixes', 'ip_address_pool'], exactly: true }],
		azurerm_virtual_network: [{ members: ['address_space', 'ip_address_pool'], exactly: true }],
	} },
	{ provider: 'hashicorp/aws', version: '6.73.0', oneOf: {
		aws_spot_instance_request: [{ members: ['ami', 'launch_template'], exactly: false }, { members: ['instance_type', 'launch_template'], exactly: false }],
	} },
	{ provider: 'hashicorp/google', version: '8.10.0', oneOf: {} },
];
