/*---------------------------------------------------------------------------------------------
 *  Azure subnets that the platform reserves by name. Each one must carry a range at least as
 *  large as the minimum below, or Azure rejects it when the code is applied.
 *--------------------------------------------------------------------------------------------*/
import type { Resource } from './model.ts';
import { addressRanges } from './networkAddressing.ts';

/** Smallest allowed block, as a prefix length (a larger number is a smaller block). */
const RESERVED_MAX_PREFIX: Readonly<Record<string, { readonly prefix: number; readonly label: string }>> = {
	GatewaySubnet: { prefix: 27, label: '/27' },
	RouteServerSubnet: { prefix: 27, label: '/27' },
	AzureFirewallSubnet: { prefix: 26, label: '/26' },
	AzureBastionSubnet: { prefix: 26, label: '/26' },
	AzureFirewallManagementSubnet: { prefix: 26, label: '/26' },
};

/** Azure keeps five addresses in every subnet (network, gateway, two for DNS, broadcast). */
export const AZURE_RESERVED_ADDRESSES = 5;

/** Problems with a reserved subnet's range, as messages for the Issues list. Empty when there are none. */
export function reservedSubnetFindings(resource: Resource): string[] {
	if (resource.provider !== 'azure' || resource.settings === undefined) { return []; }
	const raw = resource.settings.name;
	const name = raw?.trim().replace(/^"(.*)"$/, '$1');
	const rule = name ? RESERVED_MAX_PREFIX[name] : undefined;
	if (!rule) { return []; }
	const tooSmall = addressRanges(resource)
		.filter(item => item.name === 'address_prefixes' && item.range !== undefined && item.range.prefix > rule.prefix)
		.map(item => item.value);
	return tooSmall.map(range => name + ' must be ' + rule.label + ' or larger; ' + range + ' is too small for it.');
}
