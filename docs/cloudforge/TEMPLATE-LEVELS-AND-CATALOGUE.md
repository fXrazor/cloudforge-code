# Template levels and the built-in catalogue

Claude, 29 November 2026. Dale asked for research into reference architectures before the next build, and for Basic, Intermediate and Advanced to be clearly different levels in design complexity, usage and skill. This document is the brief for the next agent (Codex). It is a companion to [CLOUD-FORGE-TEMPLATE-LIBRARY-SPECIFICATION.md](CLOUD-FORGE-TEMPLATE-LIBRARY-SPECIFICATION.md).

## 1. What the sources say

| Source | What it offers | Grading |
|---|---|---|
| [Brainboard catalogue](https://www.brainboard.co/cloud-architectures) | About 100 templates. Filters are scope (Public or Organization), Terraform provider and tags; sort is by name, provider or date. A page shows the diagram, description, updated date, author, input variables and "Get this architecture". The create dialog shows the resource count. A template can be cloned into a new architecture or copied into the current one. | **None.** Simple and enterprise templates sit side by side. |
| Brainboard examples | Starters: AWS EC2 in a VPC, AWS VPC on 2 AZs, AWS serverless with CDN, Azure onboarding. Workloads: AWS ASG + LB, AWS 3-tier web app with RDS. Platforms: [Azure Landing Zone Baseline](https://www.brainboard.co/cloud-architectures/azure-landing-zone-baseline) (hub with Firewall, VPN gateway and jump host; spoke with AKS, MySQL Flexible Server and Key Vault; App Gateway, private endpoint and database subnets), Azure AKS baseline with hub-spoke, Azure private AKS, AWS network landing zone, AWS multi-account management. | — |
| [Azure VM baseline in a landing zone](https://learn.microsoft.com/azure/architecture/virtual-machines/baseline-landing-zone) | The workload team owns zonal VMs, an internal load balancer, Application Gateway with WAF, Key Vault, private endpoints with private DNS, spoke subnets and NSGs, and monitoring. The platform team owns the hub: Azure Firewall for egress, Bastion, VPN or ExpressRoute, DNS, UDRs that force 0.0.0.0/0 through the firewall, and policies. | Implicit: workload versus platform. |
| [Cloud Adoption Framework: landing zones](https://learn.microsoft.com/azure/cloud-adoption-framework/ready/landing-zone/) | A *platform* landing zone (management groups, connectivity, identity, management; one per tenant) plus one *workload* landing zone per workload. Reference topologies are hub-spoke and Virtual WAN. | Implicit: platform versus workload. |
| [AWS reference architecture diagrams](https://docs.aws.amazon.com/reference-architecture-diagrams/) | Grouped by industry and technology, for example Networking, Security & Compliance, Serverless. Examples: multi-AZ web application, multi-account security strategy, VPC Lattice multi-account connectivity. The Well-Architected pillars are operational excellence, security, reliability, performance efficiency, cost optimisation and sustainability. | None. |
| [Google Cloud Well-Architected Framework](https://docs.cloud.google.com/architecture/framework) | The same six pillars, with security also covering privacy and compliance. Guidance: "start simple, establish a minimal viable product, and resist the urge to over-engineer". Google also publishes per-pillar agent skills (`google-cloud-waf-*`). | None. |

**Finding.** None of these sources grades by level, so a clear Basic / Intermediate / Advanced rubric would set CloudForge apart. The natural split is the one all three clouds already use: **one network or one concept**, then **one production workload**, then **a shared platform that many workloads land in**.

**Finding about our built-ins.** The current levels are inflated. The "advanced" AKS template has 3 resources, "advanced" hub-spoke has 8, and "advanced" 3-tier VPC has 12. No built-in is advanced by the rubric below.

## 2. The rubric

The manifest values stay `beginner | intermediate | advanced`, because the format was locked at Checkpoint 2. The UI shows **Basic**, **Intermediate** and **Advanced**.

| | **Basic** | **Intermediate** | **Advanced** |
|---|---|---|---|
| Answers | "How do I build this one thing?" | "How do I run one workload properly?" | "How do I give many workloads a shared, governed platform?" |
| Manifest `scope` | `resource` | `workload` | `platform` or `organisation` |
| Size | 2–10 resources, one file or a few | 12–40 resources | 40–150 resources, usually modules |
| Network boundaries | 1 network, 1 region | 1 network with 2+ tiers across 2+ zones | 2+ networks (hub-spoke, Transit Gateway, Shared VPC), sometimes 2+ accounts, subscriptions or projects |
| Traffic | Direct, or one public entry | Load balancer or WAF in front, private back end, NAT egress | Central inspection (firewall), forced egress routes, private DNS, hybrid connectivity |
| Security | NSG or security group | Least-privilege tiers, Key Vault or Secrets Manager, private endpoints, no public database | Plus policy (Azure Policy, SCPs, org policies), central identity, firewall rules, flow logs |
| Operations | None | Logs and metrics for the workload, health checks, autoscaling | Central logging, diagnostic settings everywhere, alerting, DR or multi-region option |
| Well-Architected pillars | Teaches one concept | Reliability, security and operations for one workload | All six, across a platform |
| Who it is for | Learning, a first architecture | An app team going to production | A platform or cloud team |
| Prerequisites | A subscription, account or project | The same, plus quotas | Platform-level permissions; several subscriptions or accounts, or an org |
| Typical cost | Pennies to a few pounds a day | Tens of pounds a day | Can be hundreds a month. Costly parts (Firewall, VPN gateway, Network Firewall) sit behind `enable_*` switches that are off by default. |
| Parameters asked | ≤ 5 | 5–15, grouped | 10–30, grouped, with defaults that just work |

### Soft check (warnings, not errors)

Rust `validate` computes metrics from the package: resource count, distinct network boundaries (VNet, VPC or network), cross-boundary links (peering, Transit Gateway attachments, Shared VPC), and the presence of policy, logging, private DNS and firewall types. It **warns** when the declared level does not fit, for example `advanced` with one network and no inspection or logging. This is a warning so that the locked format does not change. The library shows the same metrics on the details page under **Why this level**.

## 3. Built-in set (keeps the approved 8–12)

**Decided by Dale on 29 Nov: replace the thin built-ins and keep 12 graded ones.**

Checkpoint 1 approved 8–12 built-ins of 2 MiB or less. The proposal is to **replace** the thin ones rather than add more, so there are 12 built-ins graded by the rubric. Anything extra goes to `cloudforge-templates` once Dale creates that repo.

Provider constraints follow the ones already in use: AzureRM `~> 5.14`, AWS `~> 6.0`, Google `~> 6.0`, Kubernetes `~> 2.35`. Check that each still installs and validates offline through the mirror. Do not invent new pins.

| # | Level | Id | What it contains | Replaces |
|---|---|---|---|---|
| 1 | Basic | `cloudforge.azure.basic-vnet` (1.1.0) | RG, VNet, 2 subnets, NSG + association. Optional Linux VM behind Bastion Developer SKU (`enable_vm`). | — (extends) |
| 2 | Basic | `cloudforge.aws.two-tier-vpc` (1.1.0) | VPC, IGW, public + private subnet, route tables, SG. Optional EC2 (`enable_instance`). | — (extends) |
| 3 | Basic | `cloudforge.gcp.custom-vpc` (1.1.0) | Custom VPC, subnet, firewall rules. Optional VM with OS Login (`enable_vm`). | — (extends) |
| 4 | Basic | `cloudforge.kubernetes.app-namespace` | Namespace, config map, default-deny network policy, resource quota, limit range. | — (extends) |
| 5 | Intermediate | `cloudforge.azure.zone-redundant-web-app` | RG, spoke VNet (app, data, App Gateway, PE subnets), App Gateway WAF v2, a Linux VM scale set across 3 zones, PostgreSQL Flexible Server (private access), Key Vault + private endpoint + private DNS zones, Log Analytics + diagnostic settings, NSGs, NAT gateway. | `azure.secure-spoke`, `azure.edge-perimeter` |
| 6 | Intermediate | `cloudforge.aws.three-tier-web-app` (2.0.0 of `three-tier-vpc`) | VPC over 2 AZs (public, app, data subnets), NAT per AZ, ALB + listener + target group, launch template + ASG, RDS PostgreSQL Multi-AZ in a subnet group, chained SGs, Secrets Manager for the DB password (`manage_master_user_password`), CloudWatch alarms, ALB access logs to S3. | `aws.three-tier-vpc` |
| 7 | Intermediate | `cloudforge.gcp.regional-web-app` (2.0.0 of `regional-load-balancer`) | VPC, proxy-only subnet, regional external Application Load Balancer chain, instance template + regional MIG + autoscaler + health check, Cloud Router + Cloud NAT, Cloud SQL PostgreSQL with private IP (PSA range + service networking connection), Secret Manager secret (no value), firewall rules. | `gcp.regional-load-balancer` |
| 8 | Intermediate | `cloudforge.aws.eks` (2.0.0) | VPC across 3 AZs, private node subnets, EKS cluster with private endpoint, managed node group, core add-ons (vpc-cni, coredns, kube-proxy, pod identity agent), IAM roles, KMS for secrets encryption, CloudWatch control-plane logs. | `aws.eks` |
| 9 | Advanced | `cloudforge.azure.hub-spoke` (2.0.0), named "Azure Landing Zone Hub & Spoke" | Hub VNet: Azure Firewall + firewall policy, Bastion, optional VPN gateway (`enable_vpn_gateway=false`). Two spokes peered to the hub; UDRs force 0.0.0.0/0 through the firewall; private DNS zones linked to all VNets; central Log Analytics with diagnostic settings on every resource; Azure Policy assignments (allowed locations, required tags, deny public IP in spokes); DDoS plan optional. | old `hub-spoke` 1.0.0 |
| 10 | Advanced | `cloudforge.azure.aks` (2.0.0), named "AKS Baseline in Hub & Spoke" | Follows Microsoft's AKS baseline: private AKS cluster (Azure CNI Overlay, workload identity, OIDC, Key Vault CSI, Azure Policy add-on, Container Insights) in a spoke behind an Application Gateway WAF, egress through the hub firewall, ACR with a private endpoint, Key Vault, a user node pool across zones. May reuse #9 as a module. | old `aks` |
| 11 | Advanced | `cloudforge.aws.transit-gateway-landing-zone` (2.0.0), named "AWS Network Landing Zone" | Transit Gateway with route tables for segmentation, an inspection VPC with AWS Network Firewall (`enable_network_firewall`), a central egress VPC with NAT, two workload VPCs attached, Route 53 Resolver endpoints, VPC Flow Logs to a central bucket, and RAM sharing of the TGW. Multi-account through provider aliases with `assume_role` (role ARNs as variables; account ids are never asked for in the wizard). | old landing zone |
| 12 | Advanced | `cloudforge.gcp.shared-vpc-foundation` | Shared VPC host project + 2 service project attachments, hub VPC with Cloud Router + Cloud NAT, HA VPN (`enable_ha_vpn`), Private Service Connect for Google APIs, hierarchical firewall policy, org policy constraints (`enable_org_policies`), central log sink to a bucket. | new |

The 5 deprecated built-ins (`secure-spoke`, `edge-perimeter` and the old 1.x of the four upgraded ones) are dropped from the built-ins. They can live in `cloudforge-templates` later. Architectures already created from them are unaffected, because nothing links back to the template.

## 4. What every template must ship

- **Terraform:** `fmt` clean, `validate` clean offline through the CloudForge mirror. It must stay within the safety scan (no provisioners, no `external` data source) and contain no secrets. Passwords come from managed secrets (`manage_master_user_password`, Key Vault, Secret Manager), never from defaults.
- **`layout.json`:** `visualParent` for every resource so the preview nests correctly, plus `group` names for advanced templates (Hub, Spoke 1, Inspection, …).
- **`parameters.schema.json`:** grouped (Network, Compute, Data, Security, Operations), with defaults that pass validation. Costly switches go in their own "Cost" group.
- **`README.md`:** what you get; **why this level** (the rubric rows it meets); the Well-Architected pillars covered; cost drivers and which switches turn them off; prerequisites and permissions; and links to the Microsoft, AWS or Google reference architecture it follows.
- **Manifest:** a `scope` that matches the level (section 2), honest `resourceCount`, `tags`, `categories`, and an `estimatedCost` note as author text (costs as author notes was agreed at Checkpoint 1).

## 5. UI changes for levels

- Show **Basic / Intermediate / Advanced** everywhere (`library.js` `cap(t.difficulty)` → a `LEVEL_LABEL` map). Use a three-bar level meter on cards, with the level's one-line meaning in the tooltip.
- Add a **Level** chip row next to the provider chips (All, Basic, Intermediate, Advanced). Add level shelves when no filter is set, so the three levels read as a path: "Start here", "Run a workload", "Build a platform".
- Details page: a **Why this level** block with the metrics from section 2's soft check (resources, networks, cross-network links, and badges for firewall, policy, logging and private DNS), the Well-Architected pillars, the cost switches and the prerequisites.
- Previews at 40–150 resources must stay readable on a card. Collapse leaves of the same type inside a container into a stack (`×4 NSG`), cap visible nodes per container, and keep the full diagram on the details page. Test this with #9 to #12.

## 6. Order of work for Codex

1. The rubric and level labels in the UI (section 5, first two bullets), plus Rust soft-check warnings. Small and safe.
2. Upgrade the four Basic templates (#1 to #4).
3. Build the Intermediate templates (#5 to #8), one commit each, each validated offline.
4. Build the Advanced templates (#9 to #12), one commit each; check the preview collapsing on each.
5. Update `builtin.rs` metadata, the tests (`cargo test -p cloudforge-service templates`, `node --test extensions/cloudforge/test/*.test.ts`), the handoff and the test checklist.

Constraints from the original brief still apply. Do not create a new repo without approval. Never initialise or deploy imported IaC automatically. Never overwrite silently. No undocumented proprietary APIs. No secrets in packages. Keep the Graphify mappings current.
