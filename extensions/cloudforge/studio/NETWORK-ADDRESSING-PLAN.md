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

## Slices 1–4, 5 (secondary ranges & seed parity), 6 & 7 (done)

- **Slice 1 (Address planner on the network form):** `networkAddressPlan` partitions each VNet/VPC IPv4 space into contiguous used/free segments with utilization percentage and aligned free-block candidates; rendered in the Network **Subnets** card (`ResourceFields.tsx`) with a proportional bar (click used block to reveal subnet), `/24 /26 /27 /28` size picker, and clickable free-block chips that create a subnet pre-filled with that exact CIDR.
- **Slice 2 (Reserved and special subnets + usable host count):** enforces exact names (`GatewaySubnet` /27, `AzureFirewallSubnet` /26, `AzureFirewallManagementSubnet` /26, `AzureBastionSubnet` /26, `RouteServerSubnet` /27), warns on near-miss spellings, checks provider minimum subnet sizes (Azure `/29`, AWS `/28`, GCP `/29`), and shows usable host counts (Azure/AWS reserve 5, GCP reserves 4) in subnet hints and the network Subnets card.
- **Slice 3 (Cross-network overlap):** `peeredNetworkPairs` detects directly connected or peered networks (`azurerm_virtual_network_peering`, `aws_vpc_peering_connection`, `google_compute_network_peering`) and flags overlapping address spaces as an error.
- **Slice 4 (Variables and expressions):** `evaluateCidrExpression` resolves `var.<name>` (non-sensitive defaults only) and `cidrsubnet(prefix, newbits, netnum)` so expression-built ranges participate in overlap, containment, and reserved-subnet checks.
- **Slice 5 (AWS/GCP seed parity & secondary CIDR ranges):** `subnetSeedSettings` seeds `cidr_block` (`aws_subnet`) and `ip_cidr_range` (`google_compute_subnetwork`); `addressRanges` includes `aws_vpc_ipv4_cidr_block_association` secondary VPC CIDRs; `addressFindings` validates GCP `secondary_ip_range` alignment and overlaps against primary and sibling secondary ranges.
- **Slice 6 (Convert inline subnets):** `inlineSubnetsToConvert` + one-click **Convert N inline subnets to separate resources** action in the Network Subnets card turns inline `subnet {}` blocks into separate `azurerm_subnet` resources inside the VNet and removes the inline blocks cleanly.
- **Slice 7 (Azure subnet delegations):** `AZURE_SUBNET_DELEGATIONS` / `subnetDelegationRule` enforce minimum subnet CIDR sizes for common Azure service delegations (`Microsoft.Web/serverFarms`, `Microsoft.App/environments`, `Microsoft.Sql/managedInstances`, `Microsoft.DBforPostgreSQL/flexibleServers`, `Microsoft.DBforMySQL/flexibleServers`, `Microsoft.ContainerInstance/containerGroups`, `Microsoft.Netapp/volumes`) and Azure's single-delegation-per-subnet limit.
- **Slice 8 (IPv6 / dual-stack validation):** `ipv6Range` & `formatIpv6Cidr` (128-bit `BigInt`, RFC 4291/5952 `::` compression) validate IPv6 CIDR syntax, host-bit alignment, subnet-inside-network containment, intra-network overlap, and peered-network overlap locally.

## Remaining slices

5. **AWS/GCP per-AZ layout helper**: optional multi-AZ subnet spread helper.
