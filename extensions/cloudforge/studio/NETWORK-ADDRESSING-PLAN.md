# Network addressing plan (Studio)

Status: proposed 2026-12-05 (Dale asked for this to be properly addressed). Slice 0 is built on
branch `claude/project-thread-3g35jq` (PR cloudforge-code#41).

## How Azure's model maps to CloudForge

| In Azure | In CloudForge |
| --- | --- |
| Create a virtual network with an address space (10.20.0.0/16) | Network box; **Address space** under Essential Parameters |
| Add subnets, each with a smaller range (10.20.1.0/24) | Subnet boxes placed **inside** the network box; **Address prefixes** under Essential Parameters |
| Subnets listed on the network | Network form "Subnets" card: each subnet, its range, the next free /24, "Add subnet resource inside this network" |
| IPAM pools (Virtual Network Manager) | Subnet "IP address pool" block, marked rarely needed; one or the other, not both |

Rule: subnets are separate `azurerm_subnet` resources. Inline `subnet {}` blocks on the network are
only kept for imported code; never mix the two on one network (the provider overwrites one with the other).

## Slice 0 (done)

- Checks: empty range, host bits set (10.20.1.5/24), outside the network's space, overlap between subnets.
- Hints on Address space / Address prefixes, with "Use <next free range>".
- New subnet resource pre-filled with the next free /24.
- Address space / prefixes always in Essential Parameters.
- No false "Required value" for fields set by a Terraform expression.

## Next slices

1. **Address planner on the network form** (done 6 Dec: bar of used ranges, size picker /24 /26 /27, free blocks as buttons that create a subnet with that range): a bar showing the space, used and free blocks; pick a size
   (/24, /26, /27) and click a free block to create a subnet with that range.
2. **Reserved and special subnets** (done 6 Dec: local check flags GatewaySubnet, RouteServerSubnet, AzureFirewallSubnet, AzureBastionSubnet and AzureFirewallManagementSubnet when the range is smaller than the minimum; usable-host count still to do): names and minimum sizes (GatewaySubnet /27, AzureFirewallSubnet /26,
   AzureBastionSubnet /26, AzureFirewallManagementSubnet /26); warn on wrong name or too small.
   Note Azure keeps 5 addresses in every subnet; show usable host count.
3. **Cross-network overlap**: warn when peered networks (or hub and spoke) overlap; check VPN / on-prem ranges
   entered as variables.
4. **Variables and expressions**: evaluate `cidrsubnet(var.space, 8, n)` and simple variable defaults so ranges
   built from expressions are checked too.
5. **AWS and Google parity**: VPC `cidr_block` / subnet `cidr_block`, VPC secondary ranges, Google
   `ip_cidr_range` and secondary ranges; per-AZ subnet layout helper.
6. **Convert inline subnets**: one click to turn inline `subnet {}` blocks into `azurerm_subnet` resources with
   `moved`-safe Terraform (needs the guarded save preview).
7. **Delegations and service endpoints**: guided pickers for common delegations (App Service, Container Apps,
   SQL MI) with their minimum subnet sizes.
8. **IPv6**: dual-stack ranges once IPv4 is solid.
