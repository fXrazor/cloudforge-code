# Template levels and the built-in catalogue

## Kubernetes audit on 13 December 2026

These are Terraform configurations for an existing cluster. The service registers three built-ins and the offline copy of the official index supplies three more. None provisions a hosting cloud. All six use a kubeconfig path. Verify the intended [current context](https://kubernetes.io/docs/concepts/configuration/organize-cluster-access-kubeconfig/) before planning. Network isolation requires a [policy-enforcing network plugin](https://kubernetes.io/docs/concepts/services-networking/network-policies/).

| Template | Source findings | Required checks before use |
| --- | --- | --- |
| App namespace | Namespace, quota, defaults, ConfigMap and deny-all ingress and egress. | Establish required DNS and application exceptions. Verify enforcement before relying on isolation. |
| Multi-team namespaces | Group bindings, namespace roles, quotas, network policies and cluster-scoped priority classes. | Check group names, workload mutation rights, DNS namespace and priority class ownership across teams. |
| Web app | Two replicas, readiness, resource requests, non-root nginx, TLS ingress, autoscaler and disruption budget. | Provide a namespace, ingress controller, matching TLS secret and metrics. Replace the mutable stable-alpine tag with an approved digest for deployment. |
| Blue-green release | Two deployments and a service selector controlled by live_colour. Both default image tags are identical. | Supply distinguishable images, test health and rollback, check ingress and budget for both sets of replicas. |
| Scheduled job | UTC schedule, concurrency forbidden, one-hour deadline, resource limits and service account token automount disabled. | Validate time zone support, idempotence, failure alerting, image provenance and job permissions. |
| Stateful PostgreSQL | Single replica, secret reference, volume claim, readiness and liveness probes, network policies. | Supply the credentials secret in the intended namespace, verify storage class and restore a backup. Single-replica availability is unsuitable for an HA requirement. |

All six passed backend-disabled Terraform validation. No cluster was contacted and no workload, authorization, admission policy, image vulnerability or recovery test was performed. Template availability does not imply native manifest editing or full Kubernetes provider support.

On the test machine duplicate package sources initially produced nine Kubernetes cards. The gallery now renders one result per ID and version using the same source order as service lookup. Local source records remain available for management. A differing same-version local copy still requires explicit source-aware service support for independent preview. In the desktop test six cards had loaded logos and populated diagrams. Fourteen kinds use the bundled Apache-2.0 Kubernetes resource artwork. PodDisruptionBudget and PriorityClass use the bundled Kubernetes mark because there is no dedicated drawing in this library. User icon overrides take precedence. No new artwork or licences were imported.

## Inventory recheck on 13 December 2026

The 30 built-ins and 30 indexed packages have disjoint IDs. Together they represent 60 locally discoverable templates, comprising 21 Azure, 19 AWS, 14 Google and 6 Kubernetes. Two additional backend folders, azure-edge-perimeter and azure-secure-spoke, have no registration in builtin.rs and are excluded from that total. The separate Z:/cloudforge-templates checkout at 2d668e6f was six commits behind its tracked remote. No update was fetched.

All 30 cached online archives matched their indexed SHA-256. The local copies match the checkout's Terraform and parameter schemas after newline normalization. Two local AWS packages differ from the online cache in main.tf, organisation-guardrails and serverless-web-app. Review the selected version before importing. No package was replaced.

Backend-disabled initialization and Terraform validation passed in temporary copies for 32 backend directories, 30 catalogue directories and the two distinct cached variants. Local plugin initialization warned about platform-limited lock information. The temporary lock files are not release locks. The catalogue checker, format check and 15 tool tests passed. All 60 registered templates are **partially validated**. Zero have complete live deployment, cost and architecture evidence. No package fixes or deprecation clearance claimed.

Built-in azure-linux-vm uses var.location and var.vm_size. The schema offers uksouth as an example and default. Its wizard generated eastus2 and Standard_D2s_v5 in a fixture check. Regional syntax and allowed values do not establish subscription availability. Verify [Azure SKU restrictions](https://learn.microsoft.com/en-us/azure/azure-resource-manager/troubleshooting/error-sku-not-available) before deployment.

| Architecture sample | Observed controls | Open review |
| --- | --- | --- |
| [Azure](https://learn.microsoft.com/en-us/azure/well-architected/pillars) key-vault | Purge protection and seven-day soft deletion. IP ranges enable public access. | Confirm permitted networks, recovery objectives and monitoring. |
| [AWS](https://docs.aws.amazon.com/wellarchitected/2023-04-10/framework/the-pillars-of-the-framework.html) secure-s3-bucket | Public policy and ACL blocking, versioning configuration. | Exercise recovery and review retention costs. |
| [Google](https://cloud.google.com/architecture/framework) storage-bucket | Uniform access, enforced public access prevention and force_destroy false. | Check IAM, lifecycle, location and recovery requirements. |

These are source observations. A full review of operations, security, reliability, performance, cost and sustainability is outstanding for each workload.

See [reference review and verification](#7-reference-review-and-verification) for the current implementation status and acceptance checks.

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

## 7. Reference review and verification

### How the level decision is made

- **Basic** covers one learning objective and one administrative boundary. A regional serverless API or a single Kubernetes namespace can meet this level without declaring a VPC. A public static site publishes only the intended site content. [Google Cloud Well-Architected Framework](https://docs.cloud.google.com/architecture/framework) · [Azure Storage static websites](https://learn.microsoft.com/en-us/azure/storage/blobs/storage-blob-static-website) · [Kubernetes multi-tenancy](https://kubernetes.io/docs/concepts/security/multi-tenancy/)
- **Intermediate** covers the operating responsibilities of one workload or workload environment. Separate failure paths, scoped identities, observable health and a recovery story carry more weight than the number of boxes. For managed services, queue isolation and retry handling can provide resilience without customer-managed networks or zones. [AWS Lambda with SQS](https://docs.aws.amazon.com/lambda/latest/dg/with-sqs.html) · [Azure Well-Architected Framework](https://learn.microsoft.com/en-us/azure/well-architected/) · [Azure VM baseline in a landing zone](https://learn.microsoft.com/en-us/azure/architecture/virtual-machines/baseline-landing-zone)
- **Advanced** covers shared operations and explicit ownership across workload boundaries. A multi-region reference app earns this level when it demonstrates a reusable shared platform capability such as ingress, observability, regional recovery or organisational controls, with the application as a consumer. A4, A8 and A10 need to identify the platform operator and the workload team and document the failover dependencies and recovery objectives before release. [Azure landing zones](https://learn.microsoft.com/en-us/azure/cloud-adoption-framework/ready/landing-zone/) · [AWS transit gateway connectivity](https://docs.aws.amazon.com/whitepapers/latest/aws-vpc-connectivity-options/aws-transit-gateway.html) · [Google Cloud landing-zone network design](https://cloud.google.com/architecture/landing-zones/decide-network-design)

Azure's framework has five pillars. AWS and Google Cloud include sustainability as a sixth pillar. Document the applicable pillars and the decisions that serve them in each package. Capture operational assumptions such as quota, regional capability, expected recovery behaviour and the services that continue billing while idle. [Microsoft Azure Well-Architected Framework](https://learn.microsoft.com/en-us/azure/well-architected/) · [AWS Well-Architected Framework](https://docs.aws.amazon.com/wellarchitected/latest/framework/welcome.html) · [Google Cloud Well-Architected Framework](https://docs.cloud.google.com/architecture/framework)

The service counts managed Terraform **declarations**. It does not expand **count**, **for_each**, or modules. A switchable block appears in the diagram and contributes to the count even when it is off by default. Network, firewall, policy, logging and DNS measures describe declarations. Deployment evidence comes from separately run checks for the selected inputs and environment. The level rule is advisory and keeps the manifest shape compatible.

### Static security and compliance review

| Scope | Check during authoring | Evidence needed after an authorised deployment |
| --- | --- | --- |
| Azure B1 and B2 | Check subnet NSG associations and private addressing. B1 retains Azure's default intra-VNet rule. B2 uses a caller-supplied SSH public key and Bastion Developer. | Confirm effective NSG rules, connectivity through Bastion and the approved OS patching route. |
| Azure B3 | Require TLS 1.2 for the account. Disable public access on ordinary blob containers. The static web endpoint intentionally serves public content. Front Door Standard adds a public HTTPS edge when enabled. | Confirm the classification of files in the web container, HTTPS behaviour, and billing with the edge enabled. |
| Azure Intermediate | Review managed identities, subnet delegation, private endpoint DNS, WAF and diagnostic categories for each target. Record failure domains and deployment prerequisites in the README. | Check effective private resolution and public access settings, monitor ingestion, review runtime identity roles, and rehearse service recovery. |
| Azure Advanced | Review platform and workload role boundaries, actual route next hops, policy scope, logging destinations, regional availability and cost switches. | Scope an Azure Quick Review assessment using Reader permissions, record applicable policy findings, verify forced egress, and check Key Vault key, certificate and secret expiry where applicable. |

A source review can establish the declared safeguards. Azure Quick Review and Key Vault expiry audits require a deployed scope and authorised access, and were outside this authoring pass. [Microsoft cloud security benchmark](https://learn.microsoft.com/en-us/azure/security/benchmarks/mcsb-overview) · [Azure Quick Review](https://azure.github.io/azqr/docs/) · [Azure Bastion SKU comparison](https://learn.microsoft.com/en-us/azure/bastion/bastion-sku-comparison)

### Source locations and verification checklist

| Check | Expected result |
| --- | --- |
| Package authoring | The Rust repository owns **service/templates/builtin**. Each graded package provides a README, layout, grouped parameter schema, HCL and the shared MIT licence. Rust derives the manifest file hashes, versions and resource counts at package time. |
| Offline validation | Run Terraform format, initialise a disposable copy with **-backend=false** and a CLI configuration with only a filesystem mirror, then run Terraform validate. Keep the mirrored binaries, state and lock files outside the catalogue. |
| Rust service | Run **cargo test -p cloudforge-service templates** in the service workspace. Verify package integrity, scanner findings, level warnings, details payload and the catalogue byte budget. |
| Desktop | Run the CloudForge extension Node tests. Open the library in Workbench and exercise keyboard focus, level and provider filtering, the level shelves, and the cost and prerequisites shown in template details. |
| Advanced previews | For each A1–A10 compare the card with the full details diagram. Confirm container counts, collapsed repeat types, arrows between groups and preservation of full source addresses in details. |
| Import | Confirm two independently named architectures can be created from a template and that duplicate names fail without writes. Import stays a file operation. The user initiates Get Ready separately. |
| Publishing | Release paired desktop and service revisions together. Verify the full 30-entry inventory (10 per level) and the under-2-MiB limit before packaging. |

[Terraform validate](https://developer.hashicorp.com/terraform/cli/commands/validate) · [Terraform filesystem mirrors](https://developer.hashicorp.com/terraform/cli/config/config-file#provider-installation) · [AzureRM provider registry](https://registry.terraform.io/providers/hashicorp/azurerm/latest)

### Earlier implementation checkpoint

All ten Basic templates (B1–B10), Intermediate I2, I3, I5, I6, I8 and I10, and Advanced A1 are implemented in the Rust service catalogue. Six earlier entries remain as experimental templates during the replacement. The wide catalogue target remains 30 graded templates.

A1 served as the first large fixture for the card preview and details comparison. It shares logging, private DNS, policy and optional platform services across two explicitly named spokes. Firewall, Bastion Standard, the VPN gateway and DDoS protection require opt-in. The package still needs live validation of the selected regional options, policy assignments and routes.

The [private VM diagram](diagrams/cloudforge-private-linux-vm.dot.png) is a TerraVision reference for B2. It shows the operator reaching the private VM through Bastion Developer. The [editable diagram](diagrams/cloudforge-private-linux-vm.drawio) and [source graph](diagrams/cloudforge-private-linux-vm.tvg.json) are in this repository.

Terraform 1.15.8 validated all 17 roots with the mirror as the sole provider source. The signed Windows provider archives selected were AzureRM 5.15.0, AWS 6.74.0, Google 6.50.0, Kubernetes 2.38.0 and Archive 2.8.1. The AWS Lambda templates declare the Archive 2.x provider range for inline source bundling. Validation used a disposable mirror seeded with signed archives and did not touch the user's CloudForge mirror. No cloud deployment or installed Workbench run was performed.

Catalogue work remaining at that checkpoint was I1, I4, I7, I9 and A2–A10. Follow the offline authoring checklist on each item, complete the all-Advanced preview sweep, then remove the superseded experimental entries and verify the full 30-entry count.

### Intermediate completion checkpoint

The service embeds all ten Basic and all ten Intermediate templates, plus Advanced A1. The new packages are I1 Azure Zone-Redundant Web Application, I4 AWS Three-Tier Web Application, I7 Google Cloud Regional Web Application, and I9 Google Cloud Run with Private PostgreSQL. I4 and I7 replace the earlier AWS three-tier VPC and Google Cloud regional load balancer catalogue entries. Their older scaffolds remain accessible through the topology API. Four experimental entries remain outside the 21 graded packages.

- **I1 Azure** uses WAF v2, three-zone private compute, delegated-subnet PostgreSQL with Entra-only authentication, private Key Vault and Azure Monitor diagnostics. The gateway uses a versionless secret URI for an existing PFX certificate. The source review checked v2 management ports, the gateway identity and PostgreSQL network delegation. Certificate access, effective routes and failover still need live validation. [Application Gateway network configuration](https://learn.microsoft.com/en-us/azure/application-gateway/configuration-infrastructure) · [Key Vault certificates](https://learn.microsoft.com/en-us/azure/application-gateway/key-vault-certs) · [PostgreSQL private access](https://learn.microsoft.com/en-us/azure/postgresql/network/concepts-networking-private)
- **I4 AWS** uses two zones, HTTPS ALB, private Auto Scaling, per-zone NAT, Multi-AZ RDS, and account-scoped S3 log delivery. RDS manages the administrator credential in Secrets Manager. The app owner grants a separate database role for real workload code. [ALB access logging](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/enable-access-logging.html) · [RDS administrator credentials](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/rds-secrets-manager.html)
- **I7 Google Cloud** uses a dedicated proxy subnet, regional HTTPS load balancer, autoscaled private VMs, Cloud NAT and regional private Cloud SQL. The operator supplies an existing regional certificate. The Secret Manager container starts empty. [Regional external load balancer](https://docs.cloud.google.com/load-balancing/docs/https/setting-up-reg-ext-https-lb) · [Cloud SQL private IP](https://docs.cloud.google.com/sql/docs/postgres/private-ip)
- **I9 Google Cloud** uses global HTTPS and Cloud Armor, a serverless NEG, Direct VPC egress and regional private Cloud SQL. The runtime can consume a Secret Manager version after the operator provisions the database login. Permitted internal callers can reach the default Cloud Run URL. Cloud Armor applies to load-balanced traffic. [Global serverless load balancer](https://docs.cloud.google.com/load-balancing/docs/https/setup-global-ext-https-serverless) · [Direct VPC egress](https://docs.cloud.google.com/run/docs/configuring/vpc-direct-vpc) · [Cloud Run ingress](https://docs.cloud.google.com/run/docs/securing/ingress)

The [AWS three-tier reference diagram](diagrams/cloudforge-aws-three-tier-web-app.dot.png) shows the two zones, public load balancer, private workloads, per-zone NAT, PostgreSQL primary and standby, and operations services. The database arrows show network paths available to application code. The included sample page exercises ingress and health. [Editable diagram](diagrams/cloudforge-aws-three-tier-web-app.drawio) · [TerraVision graph](diagrams/cloudforge-aws-three-tier-web-app.tvg.json)

All 21 roots passed mirror-only Terraform validation. The 130 Rust library tests and the MCP integration test passed. Chromium verified the ten Intermediate cards and all four new details diagrams using package source and a mock host. A2–A10, deployed Azure checks and installed Workbench verification remain open.

### Advanced completion checkpoint

The service embeds exactly 30 graded packages, ten per level. A2 and A6 replace earlier catalogue versions. Azure Secure Workload Spoke and Azure Edge Perimeter have been removed from the built-in list. The topology API continues to serve its own scaffolds.

| Template | Declared resources | Reference design and operator check |
| --- | ---: | --- |
| A1 Azure Hub & Spoke | 52 | Check isolated spokes, Azure Firewall routing and shared DNS after the optional services are enabled. [Azure hub-spoke architecture](https://learn.microsoft.com/en-us/azure/architecture/networking/architecture/hub-spoke) |
| A2 Azure AKS Baseline | 72 | Bind an approved Key Vault certificate, register a private application backend and test AKS image pulls through the hub firewall. [Azure AKS baseline](https://learn.microsoft.com/en-us/azure/architecture/reference-architectures/containers/aks/baseline-aks) |
| A3 Azure Virtual WAN | 45 | Verify propagated routes and effective next hops in both hubs when enabling firewall routing intent or branch VPN. [Virtual WAN routing policies](https://learn.microsoft.com/en-us/azure/virtual-wan/how-to-routing-policies) |
| A4 Azure Multi-Region Web | 61 | Approve Front Door private links to both origins. Verify health-based traffic failover and rehearse Azure SQL writer failover independently. [Azure multi-region App Service](https://learn.microsoft.com/en-us/azure/architecture/web-apps/guides/multi-region-app-service/multi-region-app-service#active-passive-architecture) |
| A5 Azure Management Groups | 45 | Review target scopes and exemptions in a test hierarchy before enforcement, Defender or subscription placement. Supply subscription IDs outside the wizard. [Azure landing zone organisation](https://learn.microsoft.com/en-us/azure/cloud-adoption-framework/ready/landing-zone/design-area/management-group-and-subscription-organization) |
| A6 AWS Network Landing Zone | 74 | Check both directions of the inspected path in each zone, independent workload routing and central DNS forwarding. [AWS Transit Gateway](https://docs.aws.amazon.com/whitepapers/latest/aws-vpc-connectivity-options/aws-transit-gateway.html) |
| A7 AWS Multi-Account Baseline | 42 | Pilot SCPs in a test OU. Verify CloudTrail delivery and review the delegated security services by region before enabling them. [AWS SCP management](https://docs.aws.amazon.com/organizations/latest/userguide/orgs_manage_policies_scps.html) · [CloudTrail organisation trails](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/creating-trail-organization.html) |
| A8 AWS Multi-Region Active–Passive | 89 | Rehearse Aurora writer promotion, Route 53 health-based failover and one-way S3 replication as separate recovery steps. Terraform 1.11 or later keeps the bootstrap database password out of saved state. [Aurora Global Database](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/aurora-global-database.html) · [S3 replication](https://docs.aws.amazon.com/AmazonS3/latest/userguide/replication.html) |
| A9 Google Cloud Shared VPC | 44 | Verify subnet IAM in both service projects, PSC DNS, folder log delivery, and optional BGP and organisation constraints. [Google Cloud landing zone network design](https://docs.cloud.google.com/architecture/landing-zones/decide-network-design) · [PSC for Google APIs](https://docs.cloud.google.com/vpc/docs/configure-private-service-connect-apis) |
| A10 Google Cloud Multi-Region Web | 56 | Test traffic away from a failed MIG region and separately rehearse Cloud SQL replica promotion and application reconnection. Publish only designated public assets to the CDN bucket. [Global external load balancing](https://docs.cloud.google.com/load-balancing/docs/https/setup-global-ext-https-compute) · [Cloud SQL cross-region replicas](https://docs.cloud.google.com/sql/docs/postgres/replication/cross-region-replicas) |

The [AWS network landing zone diagram](diagrams/cloudforge-aws-network-landing-zone.dot.png) shows A6 with the optional inspection path enabled. It traces the hop from each workload VPC through Transit Gateway, the firewall endpoint and central NAT to the internet. [Editable diagram](diagrams/cloudforge-aws-network-landing-zone.drawio) · [TerraVision graph](diagrams/cloudforge-aws-network-landing-zone.tvg.json) · [Annotations](diagrams/cloudforge-aws-network-landing-zone.yml)

All 30 roots passed Terraform 1.15.8 format and validation against a disposable filesystem mirror. The Rust tests verified the exact inventory, complete Advanced layout entries, package safety and the 2 MiB catalogue limit. The 130 Rust library tests, MCP integration and 176 extension tests passed. Chromium exercised all ten Advanced cards with the authored HCL and layout, including provider filters, collapsed stacks, container boundaries and cross-container arrows. The details diagrams retained every source address represented in the diagram, including 94 nodes in A8. The browser used a mock Workbench host. Installed Workbench and post-deployment checks remain release gates.

The protocol-1 service binary listed all 30 entries and returned ten usable Advanced details payloads with no package findings. It copied A8 into two independently named scratch architectures, rejected a duplicate name, preserved the existing files byte for byte, and created no initialization artifacts. A5’s subscription ID fields are supplied through Terraform inputs outside the wizard.

## 8. Online catalogue: 30 more templates (cloudforge-templates repo)

Claude, 30 November 2026. Dale asked for 30 more templates. They live in the **fXrazor/cloudforge-templates** repo, not in the service, so the 2 MiB built-in budget is untouched and the catalogue can grow without a desktop release. None repeats a built-in. Every template ships Terraform, **layout.json** (Advanced templates add named groups), **parameters.schema.json** with a description, help, an example and, for fields with no default, a reason it is required, a README with "Values you need", and the MIT licence. **tools/cftemplate.py check** enforces the rubric in section 2 as an error, counting resource blocks the same way as the service's **LevelMetrics**.

### Basic (10)

| Folder | Name | Resources | What it is |
|---|---|---|---|
| `azure/key-vault` | Azure Key Vault with Audit Logs | 5 | A locked-down Key Vault using Azure RBAC, purge protection and audit logs to Log Analytics. |
| `azure/container-app` | Azure Container App | 4 | A public HTTPS container on Azure Container Apps that scales to zero, with logs in Log Analytics. |
| `azure/function-app` | Azure Functions Flex Consumption | 8 | A Flex Consumption function app that reaches its storage with a managed identity instead of keys. |
| `aws/ssm-managed-instance` | AWS EC2 with Session Manager | 10 | An encrypted Amazon Linux instance you reach through Session Manager, with no SSH keys and no inbound ports. |
| `aws/secure-s3-bucket` | AWS Secure S3 Bucket | 9 | A private S3 bucket with KMS encryption, versioning, TLS-only access and lifecycle clean-up. |
| `aws/ecr-repository` | AWS ECR Container Registry | 4 | A private ECR repository with immutable tags, scan on push, KMS encryption and automatic clean-up. |
| `aws/sns-sqs-fanout` | AWS SNS to SQS Fan-out | 6 | One SNS topic that copies each message to several encrypted SQS queues, each with its own dead-letter queue. |
| `gcp/storage-bucket` | Google Cloud Storage Bucket | 2 | A private regional bucket with uniform access, public access prevention, versioning and lifecycle rules. |
| `gcp/pubsub-messaging` | Google Cloud Pub/Sub with Dead-Lettering | 8 | A Pub/Sub topic and worker subscription with retry backoff, a dead-letter topic and a dedicated worker identity. |
| `kubernetes/scheduled-job` | Kubernetes Scheduled Job | 3 | A hardened CronJob with its own service account, config map, time zone, history limits and resource limits. |

### Intermediate (10)

| Folder | Name | Resources | What it is |
|---|---|---|---|
| `azure/container-apps-private` | Azure Container Apps in a Private Network | 25 | An internal Container Apps environment in your own VNet, pulling from a private registry and reading secrets from a private Key Vault. |
| `azure/service-bus-functions` | Azure Service Bus Queue Worker | 17 | A Service Bus queue processed by a Flex Consumption function, with identity-only access, dead-letter alerts and backlog alerts. |
| `azure/cosmos-web-api` | Azure Web API with Private Cosmos DB | 17 | An App Service API that reaches Cosmos DB through a private endpoint with Entra ID data access and no keys. |
| `aws/ecs-fargate-service` | AWS ECS Fargate Web Service | 29 | A containerised web service on Fargate in private subnets behind an HTTPS load balancer, with autoscaling and alarms. |
| `aws/serverless-web-app` | AWS Serverless Web App | 23 | A static site on CloudFront and S3 with a Cognito-protected HTTP API, Lambda and DynamoDB. |
| `aws/data-lake-analytics` | AWS Data Lake with Athena | 18 | Encrypted raw, curated and results buckets with a Glue catalogue and crawler and an Athena workgroup with a scan limit. |
| `gcp/cloud-run-redis` | Google Cloud Run with Memorystore Redis | 15 | A Cloud Run service that reaches a highly available Redis cache over Direct VPC egress, with the auth string in Secret Manager. |
| `gcp/bigquery-streaming` | Google Cloud Pub/Sub to BigQuery Streaming | 15 | Events published to Pub/Sub stream straight into a partitioned BigQuery table, with dead-lettering and an alert. |
| `kubernetes/stateful-postgres` | Kubernetes PostgreSQL StatefulSet | 12 | A single-instance PostgreSQL StatefulSet with persistent storage, quotas, probes and network policies that only admit chosen namespaces. |
| `kubernetes/blue-green-release` | Kubernetes Blue-Green Release | 12 | Blue and green deployments behind one live service and ingress, so a release switches traffic in one step and back. |

### Advanced (10)

| Folder | Name | Resources | What it is |
|---|---|---|---|
| `azure/hub-spoke-private-dns` | Azure Hub and Spoke with Private DNS Resolver | 48 | A hub network with Private DNS Resolver, Private Link zones, optional firewall and Bastion, governed spokes and platform logging. |
| `azure/sentinel-soc` | Microsoft Sentinel Security Operations | 44 | A Sentinel workspace with connectors, detections, hunting queries, watchlists, automation and policies that put the monitoring agent on every machine. |
| `azure/app-gateway-waf-hub` | Azure WAF Ingress Hub for Private Web Apps | 45 | One zone-redundant Application Gateway WAF in a hub network publishing private App Service apps in peered spokes over HTTPS. |
| `azure/landing-zone-hierarchy` | Azure Landing Zone Management Groups | 44 | A Cloud Adoption Framework style management group hierarchy with policy, a custom role, central activity logs, an archive and budgets. |
| `aws/transit-gateway-hub` | AWS Transit Gateway Hub with Central Endpoints | 55 | A transit gateway connecting isolated spoke VPCs to shared VPC endpoints and one egress VPC, with flow logs and RAM sharing. |
| `aws/vpc-lattice-services` | AWS VPC Lattice Service Network | 53 | A VPC Lattice service network with IAM auth, Lambda services with canary routing, consumer VPCs, access logs and RAM sharing. |
| `aws/organisation-guardrails` | AWS Organisation Guardrails and Backup | 50 | Organisational units, service control, backup and tag policies, an organisation CloudTrail, central and DR backup vaults and security alerts. |
| `gcp/vpc-service-controls` | Google Cloud VPC Service Controls Perimeter | 43 | A service perimeter around sensitive projects with access levels, restricted-VIP networking, organisation policies and CMEK security logs. |
| `gcp/ncc-hub-spoke` | Google Cloud NCC Star Topology | 40 | A Network Connectivity Center star with shared services at the centre, workload VPCs at the edge, one network firewall policy and central network logs. |
| `gcp/central-logging` | Google Cloud Central Logging and Security Alerts | 48 | Organisation log sinks into CMEK log buckets, a SIEM export, a locked archive, data access audit settings and CIS-style security alerts. |

### Verification

- **terraform fmt -check** and **terraform validate** after filesystem-mirror init, with Terraform 1.17.2 and AzureRM 5.15.0, AWS 6.74.0, Google 6.50.0, Kubernetes 2.38.0 and Archive 2.8.1. All 30 pass.
- **python tools/cftemplate.py check** (level, safety, provider constraints, layout and parameter keys) and **build**. All 30 pack, and every manifest, parameter schema, layout and the index validate against **schemas/**.
- The wizard's own **parameterFields** over every template: 251 fields, each with a description and help, and every required field with a reason.
- Not yet run: Trivy (CI runs it), **terraform plan** or apply against real accounts, and the installed Workbench.

Advanced templates need platform permissions. The landing zone, organisation guardrails, VPC Service Controls and central logging templates act on a whole tenant or organisation, so try them in a test organisation first. Their prerequisites are in each README.
