# Provider Coverage Comparison — Terraform Registry vs CloudForge

## Future provider review — 13 December 2026

Prioritize Microsoft Entra ID (Terraform azuread) for the next provider evaluation. Existing Azure grouping of azuread_* labels is presentation only. Assess tenant identity and switching separately from subscriptions, least-privilege consent, schema versions, identity dependencies, sensitive outputs, official icons and offline validation. Review additional Terraform providers against the same criteria before advertising coverage. No new provider is enabled by this entry.

**Date:** 11 December 2026
**Method:** Registry API (registry.terraform.io/v1/providers/hashicorp/*/versions, fetched 11 Dec 2026) for latest versions; local generated schema captures (assets/provider-forms/, provenance.json) for the full resource universe; curated catalogue (src/cloudlab-core/catalog/) for first-class definitions.

## Summary

| Provider | Captured schema | Latest registry | Generated resources | Curated | Curated % |
|---|---|---|---|---|---|
| azurerm | 5.16.0 | 5.16.0 | 1115 | 48 | 4.3% |
| aws | 6.75.0 | 6.75.0 | 1775 | 35 | 2.0% |
| google | 8.12.0 | 8.12.0 | 1423 | 27 | 1.9% |

**Reading this correctly:** "Curated" is the lite, hand-reviewed tier (placement, inheritance, refs, guidance). The **generated** catalogue (4,271 resources) is what actually fills every form after ensureTypes() loads it — providerForms.test.ts proves every generated non-readOnly path reaches the form. So "not curated" ≠ "not in CloudForge". What is genuinely missing everywhere:

1. **Resources added in the 2 minor versions since the capture** (azurerm 5.15–5.16, aws 6.74–6.75, google 8.11–8.12) — needs a schema recapture (scripts/build-provider-index.ts pipeline), not hand edits.
2. **Registry modules** — modules are source references inspected at runtime by the Rust host; there is no module catalogue in CloudForge.
3. **Curated tier gaps** — types the code already references (diagnostics separate-rules, offerings, knowledge rules, fixtures) but that had no curated definition. Batch 2 (below) closes the referenced ones.

## Per-service comparison (generated universe vs curated)

### azurerm
| Service | Curated | Generated |
|---|---:|---:|
| API Management | 0 | 54 |
| Data Factory | 0 | 51 |
| Messaging | 0 | 49 |
| Database | 3 | 44 |
| Compute | 9 | 35 |
| App Service (Web Apps) | 0 | 33 |
| Sentinel | 0 | 32 |
| Spring Cloud | 0 | 30 |
| Automation | 0 | 28 |
| Storage | 1 | 27 |
| CosmosDB (DocumentDB) | 0 | 25 |
| Container | 2 | 23 |
| Stream Analytics | 0 | 23 |
| Recovery Services | 0 | 22 |
| Synapse | 0 | 22 |
| Monitor | 1 | 19 |
| DataProtection | 0 | 18 |
| IoT Hub | 0 | 18 |
| Network Manager | 0 | 18 |
| CDN | 0 | 16 |
| Log Analytics | 1 | 16 |
| Logic App | 0 | 16 |
| Policy | 1 | 16 |
| Gateway | 3 | 15 |
| Bot | 0 | 15 |
| Key Vault | 3 | 14 |
| Palo Alto | 0 | 14 |
| Security Center | 0 | 13 |
| Machine Learning | 0 | 13 |
| NetApp | 0 | 13 |
| Cognitive Services | 0 | 12 |
| Data Explorer | 0 | 12 |
| VPN | 1 | 11 |
| Network Security | 4 | 10 |
| Dev Center | 0 | 10 |
| DNS | 1 | 10 |
| Container Apps | 0 | 9 |
| Oracle | 0 | 9 |
| Private DNS | 1 | 9 |
| Application Insights | 0 | 8 |
| ExpressRoute | 0 | 8 |
| Authorization | 2 | 8 |
| Firewall | 1 | 8 |
| Load Balancer | 1 | 8 |
| Azure Stack HCI | 0 | 8 |
| Desktop Virtualization | 0 | 8 |
| Cost Management | 0 | 7 |
| Dev Test | 0 | 7 |
| Routing | 3 | 7 |
| System Center Virtual Machine Manager | 0 | 7 |
| Data Share | 0 | 6 |
| Healthcare | 0 | 6 |
| Template | 0 | 6 |
| Private DNS Resolver | 0 | 6 |
| Storage Mover | 0 | 6 |
| Other | 0 | 5 |
| Communication | 0 | 5 |
| IP Addresses | 1 | 5 |
| Digital Twins | 0 | 5 |
| HDInsight | 0 | 5 |
| Maintenance | 0 | 5 |
| Management | 0 | 5 |
| Network Watcher | 0 | 5 |
| Redis | 0 | 5 |
| Service Networking | 0 | 4 |
| ArcKubernetes | 0 | 4 |
| Batch | 0 | 4 |
| Databricks | 0 | 4 |
| Network | 2 | 4 |
| NGINX | 0 | 4 |
| Base | 1 | 4 |
| Traffic Manager | 0 | 4 |
| Azure VMware Solution | 0 | 4 |
| Active Directory Domain Services | 0 | 3 |
| App Configuration | 0 | 3 |
| Hybrid Compute | 0 | 3 |
| Automanage | 0 | 3 |
| Chaos Studio | 0 | 3 |
| Consumption | 0 | 3 |
| Datadog | 0 | 3 |
| Elastic SAN | 0 | 3 |
| Front Door | 0 | 3 |
| IoT Central | 0 | 3 |
| Managed Redis | 0 | 3 |
| Mongo Cluster | 0 | 3 |
| Network Interface | 1 | 3 |
| Subnet | 2 | 3 |
| Workloads | 0 | 3 |
| Dashboard | 0 | 2 |
| Database Migration | 0 | 2 |
| Dynatrace | 0 | 2 |
| Lighthouse | 0 | 2 |
| Load Test | 0 | 2 |
| Managed Applications | 0 | 2 |
| Network Function | 0 | 2 |
| New Relic | 0 | 2 |
| Portal | 0 | 2 |
| Private Link | 2 | 2 |
| Search | 0 | 2 |
| AAD B2C | 0 | 1 |
| Advisor | 0 | 1 |
| Analysis Services | 0 | 1 |
| Connections | 0 | 1 |
| Arc Resource Bridge | 0 | 1 |
| Attestation | 0 | 1 |
| Bastion | 1 | 1 |
| Blueprints | 0 | 1 |
| Confidential Ledger | 0 | 1 |
| Custom Providers | 0 | 1 |
| Databox Edge | 0 | 1 |
| Hardware Security Module | 0 | 1 |
| Elastic | 0 | 1 |
| Extended Location | 0 | 1 |
| Fabric | 0 | 1 |
| Fluid Relay | 0 | 1 |
| Graph Services | 0 | 1 |
| Managed DevOps Pools | 0 | 1 |
| Azure Managed Lustre File System | 0 | 1 |
| Maps | 0 | 1 |
| Protection | 0 | 1 |
| PowerBI | 0 | 1 |
| Purview | 0 | 1 |
| Qumulo | 0 | 1 |
| Red Hat OpenShift | 0 | 1 |
| Service Fabric | 0 | 1 |
| Service Fabric Managed Clusters | 0 | 1 |
| Trusted Signing | 0 | 1 |
| Video Indexer | 0 | 1 |

### aws
| Service | Curated | Generated |
|---|---:|---:|
| VPC (Virtual Private Cloud) | 12 | 68 |
| SageMaker AI | 0 | 39 |
| IAM (Identity & Access Management) | 2 | 35 |
| EC2 (Elastic Compute Cloud) | 4 | 30 |
| RDS (Relational Database) | 2 | 30 |
| API Gateway | 0 | 26 |
| QuickSight | 0 | 26 |
| S3 (Simple Storage) | 1 | 26 |
| Redshift | 0 | 25 |
| Transit Gateway | 0 | 23 |
| Lightsail | 0 | 23 |
| CloudFront | 1 | 22 |
| Bedrock AgentCore | 0 | 21 |
| Glue | 0 | 21 |
| Network Manager | 0 | 21 |
| Security Hub | 0 | 20 |
| CloudWatch Logs | 1 | 19 |
| Direct Connect | 0 | 19 |
| IoT Core | 0 | 19 |
| WorkSpaces Web | 0 | 18 |
| Connect | 0 | 17 |
| S3 Control | 0 | 17 |
| Lambda | 1 | 16 |
| SSO Admin | 0 | 15 |
| VPC Lattice | 0 | 15 |
| Config | 0 | 14 |
| Route 53 | 0 | 14 |
| SES (Simple Email) | 0 | 14 |
| SESv2 (Simple Email V2) | 0 | 14 |
| API Gateway V2 | 0 | 13 |
| Backup | 0 | 13 |
| Cognito IDP (Identity Provider) | 0 | 13 |
| DataSync | 0 | 13 |
| GuardDuty | 0 | 13 |
| Service Catalog | 0 | 13 |
| Transfer Family | 0 | 13 |
| WAF Classic Regional | 0 | 13 |
| Other | 0 | 12 |
| AppSync | 0 | 12 |
| Bedrock | 0 | 12 |
| FSx | 0 | 12 |
| End User Messaging | 0 | 12 |
| Route 53 Resolver | 0 | 12 |
| SSM (Systems Manager) | 0 | 12 |
| WAF Classic | 0 | 12 |
| DataZone | 0 | 11 |
| Directory Service | 0 | 11 |
| DMS (Database Migration) | 0 | 11 |
| EBS (EC2) | 3 | 11 |
| ECS (Elastic Container) | 0 | 11 |
| End User Messaging SMS | 0 | 11 |
| DynamoDB | 0 | 10 |
| ECR (Elastic Container Registry) | 1 | 10 |
| ElastiCache | 0 | 10 |
| Lake Formation | 0 | 10 |
| Managed Streaming for Kafka | 0 | 10 |
| OpenSearch | 0 | 10 |
| Storage Gateway | 0 | 10 |
| ELB Classic | 0 | 9 |
| App Runner | 0 | 9 |
| Auto Scaling | 0 | 9 |
| Bedrock Agents | 0 | 9 |
| CloudWatch | 0 | 9 |
| EventBridge | 0 | 9 |
| EKS (Elastic Kubernetes) | 1 | 9 |
| EC2 Image Builder | 0 | 9 |
| KMS (Key Management) | 1 | 9 |
| Macie | 0 | 9 |
| Neptune | 0 | 9 |
| Network Firewall | 0 | 9 |
| CloudWatch Observability Admin | 0 | 9 |
| Organizations | 0 | 9 |
| AMP (Managed Prometheus) | 0 | 9 |
| VPC IPAM (IP Address Manager) | 0 | 9 |
| WAF | 0 | 9 |
| AppConfig | 0 | 8 |
| Audit Manager | 0 | 8 |
| EMR | 0 | 8 |
| ELB (Elastic Load Balancing) | 2 | 8 |
| User Notifications | 0 | 8 |
| Oracle Database@AWS | 0 | 8 |
| Shield | 0 | 8 |
| App Mesh | 0 | 7 |
| AppStream 2.0 | 0 | 7 |
| Chime | 0 | 7 |
| CloudWatch Omni | 0 | 7 |
| VPN (Site-to-Site) | 0 | 7 |
| DocumentDB | 0 | 7 |
| FinSpace | 0 | 7 |
| Global Accelerator | 0 | 7 |
| Managed Grafana | 0 | 7 |
| MemoryDB | 0 | 7 |
| OpenSearch Serverless | 0 | 7 |
| RAM (Resource Access Manager) | 0 | 7 |
| Redshift Serverless | 0 | 7 |
| Resilience Hub V2 | 0 | 7 |
| S3 Tables | 0 | 7 |
| Athena | 0 | 6 |
| CodeBuild | 0 | 6 |
| Device Farm | 0 | 6 |
| EFS (Elastic File System) | 0 | 6 |
| GameLift | 0 | 6 |
| Kendra | 0 | 6 |
| Lex V2 Models | 0 | 6 |
| Location | 0 | 6 |
| Network Security Manager | 0 | 6 |
| SNS (Simple Notification) | 1 | 6 |
| Verified Access | 0 | 6 |
| X-Ray | 0 | 6 |
| ACM PCA (Certificate Manager Private Certificate Authority) | 0 | 5 |
| Amplify | 0 | 5 |
| AppFabric | 0 | 5 |
| CloudFormation | 0 | 5 |
| Detective | 0 | 5 |
| Inspector | 0 | 5 |
| SES Mail Manager | 0 | 5 |
| Elemental MediaLive | 0 | 5 |
| S3 Files | 0 | 5 |
| Secrets Manager | 1 | 5 |
| Security Lake | 0 | 5 |
| Cloud Map | 0 | 5 |
| Verified Permissions | 0 | 5 |
| WorkMail | 0 | 5 |
| WorkSpaces | 0 | 5 |
| Batch | 0 | 4 |
| CE (Cost Explorer) | 0 | 4 |
| Chime SDK Voice | 0 | 4 |
| CodeArtifact | 0 | 4 |
| CodeCommit | 0 | 4 |
| Data Exchange | 0 | 4 |
| DevOps Guru | 0 | 4 |
| DSQL | 0 | 4 |
| VPN (Client) | 0 | 4 |
| Outposts (EC2) | 0 | 4 |
| Elastic Beanstalk | 0 | 4 |
| Elasticsearch | 0 | 4 |
| CloudWatch Evidently | 0 | 4 |
| Kinesis | 0 | 4 |
| Lambda Web | 0 | 4 |
| Lex Model Building | 0 | 4 |
| License Manager | 0 | 4 |
| Route 53 Recovery Control Config | 0 | 4 |
| Route 53 Recovery Readiness | 0 | 4 |
| EventBridge Schemas | 0 | 4 |
| Service Quotas | 0 | 4 |
| SQS (Simple Queue) | 1 | 4 |
| SSM Contacts | 0 | 4 |
| Transcribe | 0 | 4 |
| Account Management | 0 | 3 |
| Application Auto Scaling | 0 | 3 |
| Bedrock Data Automation | 0 | 3 |
| Clean Rooms | 0 | 3 |
| CloudTrail | 0 | 3 |
| CodeCatalyst | 0 | 3 |
| CodeDeploy | 0 | 3 |
| CodePipeline | 0 | 3 |
| Cognito Identity | 0 | 3 |
| Control Tower | 0 | 3 |
| DynamoDB Accelerator (DAX) | 0 | 3 |
| DevOps Agent | 0 | 3 |
| FIS (Fault Injection Simulator) | 0 | 3 |
| FMS (Firewall Manager) | 0 | 3 |
| SSO Identity Store | 0 | 3 |
| Inspector Classic | 0 | 3 |
| IVS (Interactive Video) | 0 | 3 |
| Mainframe Modernization | 0 | 3 |
| Managed Streaming for Kafka Connect | 0 | 3 |
| CloudWatch Observability Access Manager | 0 | 3 |
| OpenSearch Ingestion (OSIS) | 0 | 3 |
| Rekognition | 0 | 3 |
| Route 53 Domains | 0 | 3 |
| Route 53 Profiles | 0 | 3 |
| S3 Vectors | 0 | 3 |
| Service Catalog AppRegistry | 0 | 3 |
| SFN (Step Functions) | 0 | 3 |
| Signer | 0 | 3 |
| CloudWatch Synthetics | 0 | 3 |
| IAM Access Analyzer | 0 | 2 |
| Account Access | 0 | 2 |
| ACM (Certificate Manager) | 0 | 2 |
| AppFlow | 0 | 2 |
| AppIntegrations | 0 | 2 |
| ARC (Application Recovery Controller) Zonal Shift | 0 | 2 |
| Web Services Budgets | 0 | 2 |
| Chatbot | 0 | 2 |
| Cloud9 | 0 | 2 |
| CloudFront KeyValueStore | 0 | 2 |
| CloudHSM | 0 | 2 |
| CloudSearch | 0 | 2 |
| CodeConnections | 0 | 2 |
| CodeStar Connections | 0 | 2 |
| Comprehend | 0 | 2 |
| Compute Optimizer | 0 | 2 |
| Cost Optimization Hub | 0 | 2 |
| Connect Customer Profiles | 0 | 2 |
| Data Pipeline | 0 | 2 |
| Directory Service Data | 0 | 2 |
| ECR Public | 0 | 2 |
| Elastic Transcoder | 0 | 2 |
| EMR Containers | 0 | 2 |
| S3 Glacier | 0 | 2 |
| IVS (Interactive Video) Chat | 0 | 2 |
| Keyspaces (for Apache Cassandra) | 0 | 2 |
| Kinesis Analytics V2 | 0 | 2 |
| Lambda MicroVMs | 0 | 2 |
| Elemental MediaStore | 0 | 2 |
| MQ | 0 | 2 |
| Neptune Analytics | 0 | 2 |
| CloudWatch NetworkFlow Monitor | 0 | 2 |
| CloudWatch Network Monitor | 0 | 2 |
| Payment Cryptography Control Plane | 0 | 2 |
| QLDB (Quantum Ledger Database) | 0 | 2 |
| Resource Explorer | 0 | 2 |
| Resource Groups | 0 | 2 |
| Roles Anywhere | 0 | 2 |
| CloudWatch RUM | 0 | 2 |
| EventBridge Scheduler | 0 | 2 |
| SSM Incident Manager Incidents | 0 | 2 |
| Timestream for InfluxDB | 0 | 2 |
| Timestream Write | 0 | 2 |
| Agent Registry | 0 | 1 |
| CloudWatch Application Insights | 0 | 1 |
| ARC (Application Recovery Controller) Region Switch | 0 | 1 |
| Auto Scaling Plans | 0 | 1 |
| BCM Data Exports | 0 | 1 |
| Billing | 0 | 1 |
| Chime SDK Media Pipelines | 0 | 1 |
| Cloud Control API | 0 | 1 |
| CodeGuru Profiler | 0 | 1 |
| CodeGuru Reviewer | 0 | 1 |
| CodeStar Notifications | 0 | 1 |
| Cost and Usage Report | 0 | 1 |
| DLM (Data Lifecycle Manager) | 0 | 1 |
| DocumentDB Elastic | 0 | 1 |
| DRS (Elastic Disaster Recovery) | 0 | 1 |
| Wavelength | 0 | 1 |
| EMR Serverless | 0 | 1 |
| CloudWatch Internet Monitor | 0 | 1 |
| Invoicing | 0 | 1 |
| Kinesis Analytics | 0 | 1 |
| Kinesis Firehose | 0 | 1 |
| Kinesis Video | 0 | 1 |
| Lambda Core | 0 | 1 |
| Elemental MediaConvert | 0 | 1 |
| Elemental MediaPackage | 0 | 1 |
| Elemental MediaPackage Version 2 | 0 | 1 |
| MWAA (Managed Workflows for Apache Airflow) | 0 | 1 |
| User Notifications Contacts | 0 | 1 |
| Outposts | 0 | 1 |
| EventBridge Pipes | 0 | 1 |
| Pricing Plan Manager | 0 | 1 |
| Amazon Q Business | 0 | 1 |
| Recycle Bin (RBin) | 0 | 1 |
| Redshift Data | 0 | 1 |
| Resilience Hub | 0 | 1 |
| S3 on Outposts | 0 | 1 |
| Savings Plans | 0 | 1 |
| Serverless Application Repository | 0 | 1 |
| SSM Quick Setup | 0 | 1 |
| SWF (Simple Workflow) | 0 | 1 |
| Timestream Query | 0 | 1 |
| User Experience Customization | 0 | 1 |

### google
| Service | Curated | Generated |
|---|---:|---:|
| Compute Engine | 5 | 76 |
| Identity-Aware Proxy | 0 | 56 |
| Dataplex | 0 | 46 |
| Other | 2 | 44 |
| Load Balancing | 4 | 43 |
| Apigee | 0 | 42 |
| Vertex AI | 0 | 34 |
| VPC Network | 5 | 32 |
| Network Security | 0 | 29 |
| Network Services | 0 | 28 |
| Chronicle | 0 | 25 |
| Firewall | 1 | 22 |
| Cloud Healthcare | 0 | 22 |
| Cloud (Stackdriver) Logging | 0 | 22 |
| Discovery Engine | 0 | 20 |
| Cloud IAM | 0 | 20 |
| Gemini for Google Cloud | 0 | 19 |
| Cloud Storage | 1 | 19 |
| Data Catalog | 0 | 18 |
| GKEHub | 0 | 18 |
| Access Context Manager (VPC Service Controls) | 0 | 17 |
| Cloud Run (v2 API) | 1 | 16 |
| Biglake | 0 | 15 |
| BigQuery | 1 | 15 |
| Cloud Bigtable | 0 | 15 |
| Dataproc | 0 | 15 |
| Dialogflow CX | 0 | 15 |
| Cloud Pub/Sub | 2 | 15 |
| Security Command Center (SCC) | 0 | 15 |
| Cloud Deploy | 0 | 14 |
| Dataproc Metastore | 0 | 14 |
| Network Connectivity | 0 | 14 |
| Security Command Center (SCC) v2 API | 0 | 14 |
| Oracle Database | 0 | 13 |
| BigLake Hive Metastore | 0 | 12 |
| Dialogflow | 0 | 12 |
| Cloud Key Management Service | 2 | 12 |
| Cloud (Stackdriver) Monitoring | 0 | 11 |
| Google Cloud NetApp Volumes | 0 | 11 |
| Secret Manager | 0 | 11 |
| Cloud Spanner | 0 | 11 |
| BigQuery Analytics Hub | 0 | 10 |
| Eventarc | 0 | 10 |
| Backup for GKE | 0 | 10 |
| Migration Center | 0 | 10 |
| Certificate Authority Service | 0 | 10 |
| Secure Source Manager | 0 | 10 |
| Customer Engagement Suite | 0 | 9 |
| Dataform | 0 | 9 |
| Cloud DNS | 1 | 9 |
| Service Directory | 0 | 9 |
| Tags | 0 | 9 |
| Cloud VMware Engine | 0 | 9 |
| Cloud Workstations | 0 | 9 |
| App Engine | 0 | 8 |
| Backup and DR Service | 0 | 8 |
| BeyondCorp | 0 | 8 |
| Contact Center AI Insights | 0 | 8 |
| Firebase App Check | 0 | 8 |
| Identity Platform | 0 | 8 |
| API Hub | 0 | 7 |
| Colab Enterprise | 0 | 7 |
| Cloud Endpoints | 0 | 7 |
| Firestore | 0 | 7 |
| App Lifecycle Manager (SaaS Runtime) | 0 | 7 |
| Artifact Registry | 0 | 6 |
| Certificate Manager | 0 | 6 |
| Container Registry | 0 | 6 |
| Data Loss Prevention | 0 | 6 |
| Anthos On-Prem | 0 | 6 |
| Managed Kafka | 0 | 6 |
| Observability | 0 | 6 |
| Cloud SQL | 1 | 6 |
| App Hub | 0 | 5 |
| BigQuery Reservation | 0 | 5 |
| Cloud Billing | 0 | 5 |
| Binary Authorization | 0 | 5 |
| Cloud Identity | 0 | 5 |
| Cloud Run | 0 | 5 |
| Cloud Build v2 | 0 | 5 |
| Application Design Center | 0 | 5 |
| Firebase App Hosting | 0 | 5 |
| Memorystore (Redis) | 0 | 5 |
| Resource Manager | 0 | 5 |
| Agent Identity | 0 | 4 |
| AlloyDB | 0 | 4 |
| BigQuery Connection | 0 | 4 |
| BigQuery Data Policy | 0 | 4 |
| BigQuery Data Policy V2 | 0 | 4 |
| Cloud Tasks | 0 | 4 |
| Cloud Functions (2nd gen) | 0 | 4 |
| Cloud Functions | 0 | 4 |
| Cloud Data Fusion | 0 | 4 |
| Developer Connect | 0 | 4 |
| Document AI | 0 | 4 |
| Gemini Data Analytics | 0 | 4 |
| Network Management | 0 | 4 |
| Parameter Manager | 0 | 4 |
| Security Command Center Management (SCC) | 0 | 4 |
| Cloud Source Repositories | 0 | 4 |
| Vertex AI Workbench | 0 | 4 |
| Cloud Asset Inventory | 0 | 3 |
| Cloud Security Compliance | 0 | 3 |
| Cloud Build | 0 | 3 |
| ContainerAzure | 0 | 3 |
| DatabaseMigrationService | 0 | 3 |
| Dataflow | 0 | 3 |
| Dataproc on GDC | 0 | 3 |
| Datastream | 0 | 3 |
| Google Distributed Cloud Edge | 0 | 3 |
| Distributed Cloud Edge Network | 0 | 3 |
| Filestore | 0 | 3 |
| Access Approval | 0 | 3 |
| Integration Connectors | 0 | 3 |
| Memorystore | 0 | 3 |
| OS Config v2 | 0 | 3 |
| Cloud Storage Control | 0 | 3 |
| Vector Search | 0 | 3 |
| Managed Microsoft Active Directory | 0 | 2 |
| Agent Registry | 0 | 2 |
| BigQuery Data Transfer | 0 | 2 |
| Cloud Quotas | 0 | 2 |
| Managed Service for Apache Airflow | 0 | 2 |
| ContainerAws | 0 | 2 |
| Kubernetes (Container) Engine | 1 | 2 |
| Data Lineage | 0 | 2 |
| Document AI Warehouse | 0 | 2 |
| Firebaserules | 0 | 2 |
| Application Integration | 0 | 2 |
| Model Armor | 0 | 2 |
| Organization Policy | 0 | 2 |
| OS Config | 0 | 2 |
| Security Posture | 0 | 2 |
| Service Networking | 0 | 2 |
| Site Verification | 0 | 2 |
| Cloud Storage FTP | 0 | 2 |
| Cloud Storage Insights | 0 | 2 |
| Storage Transfer Service | 0 | 2 |
| Transcoder | 0 | 2 |
| Agentic Applications | 0 | 1 |
| Apikeys | 0 | 1 |
| AssuredWorkloads | 0 | 1 |
| Blockchain Node Engine | 0 | 1 |
| Cloud Intrusion Detection Service | 0 | 1 |
| Cloud Scheduler | 0 | 1 |
| Cloud Support | 0 | 1 |
| Cloud Domains | 0 | 1 |
| Cloud Composer | 0 | 1 |
| Infrastructure Manager | 0 | 1 |
| ContainerAttached | 0 | 1 |
| DataPipeline | 0 | 1 |
| Cloud Deployment Manager | 0 | 1 |
| Essential Contacts | 0 | 1 |
| Firebase Data Connect | 0 | 1 |
| Firebase Remote Config | 0 | 1 |
| Cluster Director | 0 | 1 |
| License Manager | 0 | 1 |
| Looker (Google Cloud core) | 0 | 1 |
| Google Cloud Managed Lustre | 0 | 1 |
| Memcache | 0 | 1 |
| OS Login | 0 | 1 |
| Parallelstore | 0 | 1 |
| Privileged Access Manager | 0 | 1 |
| Public CA | 0 | 1 |
| RecaptchaEnterprise | 0 | 1 |
| Security Command Center | 0 | 1 |
| Cloud Storage Batch Operations | 0 | 1 |
| Serverless VPC Access | 0 | 1 |
| Workflows | 0 | 1 |
| Workload Identity API | 0 | 1 |

## Curated Batch 2 (11 Dec 2026) — types already referenced by CloudForge code

Selected by scanning src/ for provider type literals outside the catalogue (excluding the generated icon seed and rules data): 114 meaningful referenced-but-not-curated types. Batch 2 curates the ones with live code paths (diagnostics separate-rules, inline-rule conversion, live offerings, fixtures, knowledge rules):

**Azure:** azurerm_network_security_rule, azurerm_subnet_route_table_association, azurerm_route, azurerm_network_interface_security_group_association, azurerm_user_assigned_identity, azurerm_role_assignment, azurerm_key_vault_secret, azurerm_container_registry, azurerm_mssql_server, azurerm_mssql_database, azurerm_postgresql_flexible_server, azurerm_firewall, azurerm_monitor_diagnostic_setting, azurerm_policy_definition

**AWS:** aws_iam_policy, aws_security_group_rule, aws_vpc_security_group_ingress_rule, aws_vpc_security_group_egress_rule, aws_route, aws_launch_template, aws_sns_topic, aws_secretsmanager_secret, aws_ecr_repository, aws_db_subnet_group, aws_cloudfront_distribution, aws_vpc_peering_connection

**GCP:** google_service_account, google_compute_instance_template, google_compute_router_nat, google_compute_address, google_compute_backend_service, google_compute_url_map, google_compute_target_http_proxy, google_compute_global_forwarding_rule, google_project

Remaining referenced-but-not-curated (policy-document family aws_*_policy, IAM binding/member/policy variants, load-balancer regional variants, org/folder types) stay generated-only by design: they are reached through the generated palette or policy-document flows, and hand-curating IAM variants adds little beyond what the generator already renders.

## Variations (SKUs, sizes, versions)

- Azure VM/VMSS sizes, AKS versions, disk SKUs, storage SKUs, Postgres SKUs: live offerings pickers keyed by location (azureVmOfferings.ts, dbOfferings.ts).
- AWS instance types, EKS versions, RDS classes/engines, AZs: live pickers (awsOfferings.ts, dbOfferings.ts, storageZonesOfferings.ts).
- GCP machine types, GKE versions, SQL tiers, zones: live pickers (gcpOfferings.ts).
- Remaining free-text variation fields (EBS volume type, GCP disk type, Lambda runtime) have no host payload yet — backend work, listed in the audit §7.6.

## Recapture (done 11 Dec 2026)

Generated schemas recaptured at azurerm **5.16.0** (1,115 resources, +6), aws **6.75.0** (1,775, +9), google **8.12.0** (1,423, +27) via `scripts/capture-provider-schemas.mjs` + `scripts/import-provider-forms.mjs --source Z:\CLOUDLAB FORGE 3.0`. New catalogue icon seed regenerated; 42 `unreviewed` provider-intelligence records added for the new types. Documentation evidence remains at the local provider-repo revisions (supplementary by design). Next recapture when registry latest advances again.
