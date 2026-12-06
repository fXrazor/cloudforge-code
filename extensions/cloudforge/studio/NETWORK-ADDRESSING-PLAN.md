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

## Slices 2–4 (done)

- **Reserved and special subnets + usable host count:** enforces exact names (`GatewaySubnet` /27, `AzureFirewallSubnet` /26, `AzureFirewallManagementSubnet` /26, `AzureBastionSubnet` /26, `RouteServerSubnet` /27), warns on near-miss spellings, checks provider minimum subnet sizes (Azure `/29`, AWS `/28`, GCP `/29`), and shows usable host counts (Azure/AWS reserve 5, GCP reserves 4) in subnet hints and the network Subnets card.
- **Cross-network overlap:** `peeredNetworkPairs` detects directly connected or peered networks (`azurerm_virtual_network_peering`, `aws_vpc_peering_connection`, `google_compute_network_peering`) and flags overlapping address spaces as an error.
- **Variables and expressions:** `evaluateCidrExpression` resolves `var.<name>` (non-sensitive defaults only) and `cidrsubnet(prefix, newbits, netnum)` so expression-built ranges participate in overlap, containment, and reserved-subnet checks.
- **AWS/GCP seed parity (partial Slice 5):** `subnetSeedSettings` seeds `cidr_block` (`aws_subnet`) and `ip_cidr_range` (`google_compute_subnetwork`) alongside `address_prefixes` (`azurerm_subnet`).

## Remaining slices

1. **Address planner on the network form**: a bar showing the space, used and free blocks; pick a size
   (/24, /26, /27) and click a free block to create a subnet with that range.
5. **AWS and Google parity (remaining)**: VPC secondary ranges, Google secondary ranges, and per-AZ subnet layout helper.
6. **Convert inline subnets**: one click to turn inline `subnet {}` blocks into `azurerm_subnet` resources with
   `moved`-safe Terraform (needs the guarded save preview).
7. **Delegations and service endpoints**: guided pickers for common delegations (App Service, Container Apps,
   SQL MI) with their minimum subnet sizes.
8. **IPv6**: dual-stack ranges once IPv4 is solid.
