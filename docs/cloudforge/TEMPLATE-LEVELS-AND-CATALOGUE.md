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

## 3. Built-in set: 30 graded templates

**Decided by Dale on 29 Nov:** replace the thin built-ins and ship **30 graded built-ins, 10 at each level**. This replaces the 8–12 limit from Checkpoint 1. Keep all 30 under 2 MiB in total; the Terraform is text, so this is about 60 KB each. Extra templates go to `cloudforge-templates` later.

Provider constraints follow the ones already in use: AzureRM `~> 5.14`, AWS `~> 6.0`, Google `~> 6.0`, Kubernetes `~> 2.35`. Check that each still installs and validates offline through the mirror. Do not invent new pins. Where an existing id is reused for a much bigger template, bump its major version (2.0.0).

By provider there are 11 Azure, 9 AWS, 7 Google Cloud and 3 Kubernetes templates. Featured shows two per level.

### Basic (10): one concept, one network, 2–10 resources, `scope: resource`

| # | Id | What it contains |
|---|---|---|
| B1 | `cloudforge.azure.basic-vnet` (1.1.0) | RG, VNet, 2 subnets, NSG + association. |
| B2 | `cloudforge.azure.linux-vm` | RG, VNet, subnet, NSG, NIC, Linux VM with SSH key from a variable, Bastion Developer SKU (no public IP on the VM). |
| B3 | `cloudforge.azure.static-website` | RG, storage account with static website, optional Front Door Standard (`enable_front_door=false`). |
| B4 | `cloudforge.aws.two-tier-vpc` (1.1.0) | VPC, IGW, public + private subnet, route tables, security group. |
| B5 | `cloudforge.aws.static-website` | Private S3 bucket, CloudFront with Origin Access Control, bucket policy. |
| B6 | `cloudforge.aws.serverless-api` | HTTP API Gateway, Lambda (inline zip from `archive_file`), IAM role, DynamoDB table, log group. |
| B7 | `cloudforge.gcp.custom-vpc` (1.1.0) | Custom VPC, subnet, firewall rules, optional VM with OS Login (`enable_vm`). |
| B8 | `cloudforge.gcp.cloud-run-service` | Cloud Run service (public sample image), service account, Artifact Registry repo, IAM invoker binding (`allow_public=false`). |
| B9 | `cloudforge.kubernetes.app-namespace` (1.1.0) | Namespace, config map, default-deny network policy, resource quota, limit range. |
| B10 | `cloudforge.kubernetes.web-app` | Deployment, Service, Ingress, HPA, PodDisruptionBudget. |

### Intermediate (10): one production workload, 12–40 resources, `scope: workload`

| # | Id | What it contains |
|---|---|---|
| I1 | `cloudforge.azure.zone-redundant-web-app` | Spoke VNet (app, data, App Gateway, PE subnets), App Gateway WAF v2, Linux VM scale set over 3 zones, PostgreSQL Flexible Server (private access), Key Vault + private endpoint + private DNS, Log Analytics + diagnostic settings, NSGs, NAT gateway. |
| I2 | `cloudforge.azure.app-service-private` | App Service plan (zone redundant) + Linux web app with VNet integration, Azure SQL with private endpoint, Key Vault references, managed identity, Application Insights + Log Analytics, private DNS zones. |
| I3 | `cloudforge.azure.aks-cluster` | AKS (Azure CNI Overlay, workload identity, OIDC, Key Vault CSI, Container Insights), system + user node pools over zones, ACR with AcrPull role, Key Vault, VNet + subnets. |
| I4 | `cloudforge.aws.three-tier-web-app` | 2.0.0 of `three-tier-vpc`. VPC over 2 AZs (public, app, data subnets), NAT per AZ, ALB + listener + target group, launch template + ASG, RDS PostgreSQL Multi-AZ, chained SGs, `manage_master_user_password`, CloudWatch alarms, ALB access logs to S3. |
| I5 | `cloudforge.aws.eks` | 2.0.0. VPC over 3 AZs, private node subnets, EKS with private endpoint, managed node group, add-ons (vpc-cni, coredns, kube-proxy, pod identity agent), IAM roles, KMS secrets encryption, control-plane logs. |
| I6 | `cloudforge.aws.event-driven-pipeline` | EventBridge bus + rule, SQS queue + DLQ, Lambda consumer with event source mapping, DynamoDB, SNS alarm topic, CloudWatch alarms on DLQ depth and errors, X-Ray tracing. |
| I7 | `cloudforge.gcp.regional-web-app` | 2.0.0 of `regional-load-balancer`. VPC, proxy-only subnet, regional external Application LB chain, instance template + regional MIG + autoscaler + health check, Cloud Router + NAT, Cloud SQL PostgreSQL with private IP (PSA), Secret Manager secret (no value), firewall rules. |
| I8 | `cloudforge.gcp.gke-private` | VPC with secondary ranges, private GKE Standard cluster (workload identity, shielded nodes, release channel), node pool over zones, Cloud Router + NAT, Artifact Registry, node service account with minimum roles. |
| I9 | `cloudforge.gcp.cloud-run-with-sql` | Cloud Run with Direct VPC egress, Cloud SQL private IP, Secret Manager for the DB password, a global external Application LB with a serverless NEG, Cloud Armor policy. |
| I10 | `cloudforge.kubernetes.multi-team-namespaces` | Namespaces per team (from a map variable), RBAC roles and bindings, quotas, limit ranges, default-deny plus allow-DNS network policies, PriorityClasses. |

### Advanced (10): a shared platform, 40–150 resources, `scope: platform` or `organisation`

| # | Id | What it contains |
|---|---|---|
| A1 | `cloudforge.azure.hub-spoke` | 2.0.0, "Azure Landing Zone Hub & Spoke". Hub: Azure Firewall + policy, Bastion, optional VPN gateway (`enable_vpn_gateway=false`). Two spokes peered; UDRs force 0.0.0.0/0 through the firewall; private DNS zones linked to all VNets; central Log Analytics with diagnostics on every resource; Azure Policy (allowed locations, required tags, deny public IP in spokes); optional DDoS plan. |
| A2 | `cloudforge.azure.aks` | 2.0.0, "AKS Baseline in Hub & Spoke". It follows Microsoft's AKS baseline: private AKS in a spoke behind App Gateway WAF, egress through the hub firewall, ACR + Key Vault with private endpoints, Azure Policy add-on, Container Insights, user pool over zones. It may reuse A1 as a module. |
| A3 | `cloudforge.azure.virtual-wan` | Virtual WAN, two regional secured hubs (Firewall in the hub, `enable_firewall`), routing intent, spokes in each region connected to their hub, optional VPN sites (`enable_vpn=false`), central logging. |
| A4 | `cloudforge.azure.multi-region-web-app` | Front Door Premium with WAF and health probes, two regional App Service + private endpoint stacks, Azure SQL failover group, Key Vault per region, Log Analytics. Active-passive. |
| A5 | `cloudforge.azure.management-groups` | Organisation scope, after the CAF platform landing zone. A management group hierarchy (Platform, Landing zones (Corp, Online), Sandbox, Decommissioned), policy initiatives assigned per level, Defender for Cloud plans (`enable_defender`), Activity Log to central Log Analytics. Subscription ids come in as variables (the wizard never asks for them). |
| A6 | `cloudforge.aws.transit-gateway-landing-zone` | 2.0.0, "AWS Network Landing Zone". TGW with segmentation route tables, inspection VPC with Network Firewall (`enable_network_firewall`), central egress VPC with NAT, two workload VPCs attached, Route 53 Resolver endpoints, flow logs to a central bucket, RAM share. Multi-account through provider aliases with `assume_role`. |
| A7 | `cloudforge.aws.multi-account-baseline` | Organisation scope. AWS Organizations OUs (Security, Infrastructure, Workloads, Sandbox), SCPs (deny leaving org, deny root, region allow list), organisation CloudTrail to a log-archive bucket with KMS, Config aggregator, GuardDuty and Security Hub delegated admin (`enable_*`). |
| A8 | `cloudforge.aws.multi-region-active-passive` | Two regional stacks (VPC, ALB, ASG) via provider aliases, Aurora PostgreSQL Global Database, Route 53 failover records with health checks, S3 cross-region replication, CloudWatch dashboards. |
| A9 | `cloudforge.gcp.shared-vpc-foundation` | Shared VPC host + 2 service project attachments, hub VPC with Cloud Router + NAT, HA VPN (`enable_ha_vpn`), Private Service Connect for Google APIs, hierarchical firewall policy, org policies (`enable_org_policies`), central log sink. |
| A10 | `cloudforge.gcp.multi-region-web-app` | Global external Application LB with Cloud Armor, MIGs in two regions behind one backend service, Cloud SQL primary + cross-region read replica, Cloud NAT per region, Cloud CDN for static assets, uptime checks and alert policies. |

**Dropped:**
- `azure.secure-spoke`, `azure.edge-perimeter`: folded into B1, I1 and A1;
- the old 1.x of `three-tier-vpc`, `regional-load-balancer`, `aks`, `eks`, `hub-spoke` and the landing zone.

Architectures already created from these are unaffected, because nothing links back to the template.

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
- Previews at 40–150 resources must stay readable on a card. Collapse leaves of the same type inside a container into a stack (`×4 NSG`), cap visible nodes per container, and keep the full diagram on the details page. Test this with A1 to A10.

## 6. Order of work for Codex

1. The rubric and level labels in the UI (section 5, first two bullets), plus Rust soft-check warnings. Small and safe.
2. Build the 10 Basic templates (B1 to B10).
3. Build the 10 Intermediate templates (I1 to I10).
4. Build the 10 Advanced templates (A1 to A10), checking the preview collapsing on each.
   For all three batches, make one commit per template and validate each one offline. Push after each batch so Dale can test as you go.
5. Update `builtin.rs` metadata, the tests (`cargo test -p cloudforge-service templates`, `node --test extensions/cloudforge/test/*.test.ts`), the handoff and the test checklist.

Constraints from the original brief still apply. Do not create a new repo without approval. Never initialise or deploy imported IaC automatically. Never overwrite silently. No undocumented proprietary APIs. No secrets in packages. Keep the Graphify mappings current.
