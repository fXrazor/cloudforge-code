/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The provider's own page about each kind of block, with one sentence from it, word for word. A line with ">" is a page and its
// title; the lines below it are the kinds of block it explains and the sentence. "…" means that the sentence goes on. Without a
// sentence only the page is shown. Check them with `node src/learning/plainWords/checkOfficialPages.ts`. How to add one: README.md.
//
// The sentences are quotations with a link to their page: Microsoft Learn, AWS, Google Cloud and Kubernetes documentation. Last read on
// 27 December 2026.

export const OFFICIAL_PAGES = `
> https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/overview | What is Azure Resource Manager?
azurerm_resource_group | A resource group is a container that you use to manage related resources for an Azure solution.
azurerm_subscription
> https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-overview | What is Azure Virtual Network?
azurerm_virtual_network | Azure Virtual Network provides the fundamental building block for your private network in Azure.
> https://learn.microsoft.com/en-us/azure/virtual-network/virtual-network-manage-subnet | Add, change, or delete a subnet
azurerm_subnet | Azure virtual network subnets are essential containers where all Azure resources are deployed within a virtual network.
> https://learn.microsoft.com/en-us/azure/virtual-network/virtual-network-peering-overview | Azure Virtual Network Peering
azurerm_virtual_network_peering | Azure Virtual Network peering enables you to seamlessly connect two or more virtual networks in Azure, making them appear as one for connectivity purposes.
> https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-name-resolution-for-vms-and-role-instances | Azure Virtual Network Name Resolution Guide
azurerm_virtual_network_dns_servers | When you use your own DNS servers, you can specify multiple DNS servers per virtual network.
> https://learn.microsoft.com/en-us/azure/virtual-network/virtual-network-network-interface | Create, Change, or Delete Azure Network Interfaces
azurerm_network_interface | A network interface (NIC) enables an Azure virtual machine (VM) to communicate with internet, Azure, and on-premises resources.
> https://learn.microsoft.com/en-us/azure/virtual-network/network-security-groups-overview | Azure network security groups overview
azurerm_network_security_group | A network security group contains security rules that allow or deny inbound network traffic to, or outbound network traffic from, several types of Azure resources.
azurerm_network_security_rule | Security rules are evaluated and applied based on the five-tuple information of source, source port, destination, destination port, and protocol.
azurerm_subnet_network_security_group_association | You can use an Azure network security group to filter network traffic between Azure resources in Azure virtual networks.
> https://learn.microsoft.com/en-us/azure/virtual-network/ip-services/public-ip-addresses | Public IP addresses in Azure
azurerm_public_ip | Public IP addresses allow Internet resources to communicate inbound to Azure resources.
> https://learn.microsoft.com/en-us/azure/nat-gateway/nat-overview | What Is Azure NAT Gateway?
azurerm_nat_gateway azurerm_nat_gateway_public_ip_association azurerm_subnet_nat_gateway_association | Use Azure NAT Gateway to let all instances in a subnet connect outbound to the internet while remaining fully private.
> https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-udr-overview | Azure virtual network traffic routing
azurerm_route_table azurerm_subnet_route_table_association | In Azure, you create a route table and then associate the route table to zero or more virtual network subnets.
azurerm_route | You can override some of the Azure system routes with custom routes and add more custom routes to route tables.
> https://learn.microsoft.com/en-us/azure/application-gateway/overview | What is Azure Application Gateway
azurerm_application_gateway | Azure Application Gateway is a web traffic load balancer that helps you manage traffic to your web applications.
> https://learn.microsoft.com/en-us/azure/web-application-firewall/ag/policy-overview | WAF Policy Overview
azurerm_web_application_firewall_policy | Web Application Firewall Policies contain all the WAF settings and configurations.
> https://learn.microsoft.com/en-us/azure/firewall/overview | What is Azure Firewall?
azurerm_firewall | Azure Firewall is a cloud-native, intelligent network firewall security service that offers top-tier threat protection for your Azure cloud workloads.
> https://learn.microsoft.com/en-us/azure/firewall-manager/policy-overview | Azure Firewall Manager policy overview
azurerm_firewall_policy | Firewall Policy is the recommended method to configure your Azure Firewall.
> https://learn.microsoft.com/en-us/azure/firewall/policy-rule-sets | Azure Firewall policy rule sets
azurerm_firewall_policy_rule_collection_group
> https://learn.microsoft.com/en-us/azure/firewall/ip-groups | IP Groups in Azure Firewall
azurerm_ip_group | IP Groups make it easy to group and manage IP addresses for Azure Firewall rules.
> https://learn.microsoft.com/en-us/azure/bastion/bastion-overview | What is Azure Bastion?
azurerm_bastion_host | Azure Bastion is a fully managed PaaS service that provides secure and seamless RDP/SSH connectivity to your virtual machines directly over TLS from the Azure portal, or via the native SSH or RDP client already installed on your local computer.
> https://learn.microsoft.com/en-us/azure/ddos-protection/ddos-protection-overview | Azure DDoS Protection Overview
azurerm_network_ddos_protection_plan
> https://learn.microsoft.com/en-us/azure/vpn-gateway/vpn-gateway-about-vpngateways | About Azure VPN Gateway
azurerm_virtual_network_gateway | Azure VPN Gateway service can be used to send encrypted traffic between an Azure virtual network and on-premises locations over the public Internet.
azurerm_virtual_network_gateway_connection | A cross-premises IPsec/IKE VPN tunnel connection between the VPN gateway and an on-premises VPN device.
> https://learn.microsoft.com/en-us/azure/vpn-gateway/vpn-gateway-about-vpn-gateway-settings | Azure VPN Gateway configuration settings
azurerm_local_network_gateway | When you're working with a VPN gateway site-to-site architecture, the local network gateway usually represents your on-premises network and the corresponding VPN device.
> https://learn.microsoft.com/en-us/azure/virtual-wan/virtual-wan-about | Azure Virtual WAN Overview
azurerm_virtual_wan | The virtualWAN resource represents a virtual overlay of your Azure network and is a collection of multiple resources.
azurerm_virtual_hub | A virtual hub is a Microsoft-managed virtual network.
azurerm_virtual_hub_connection | The hub virtual network connection resource is used to connect the hub seamlessly to your virtual network.
azurerm_vpn_gateway | From your on-premises network (vpnsite), you can connect to a VPN gateway inside the virtual hub, connect ExpressRoute circuits to a virtual hub, or even connect mobile users to a point-to-site gateway in the virtual hub.
azurerm_vpn_site
azurerm_vpn_gateway_connection
> https://learn.microsoft.com/en-us/azure/virtual-wan/how-to-routing-policies | How to configure Virtual WAN Hub routing policies
azurerm_virtual_hub_routing_intent | Routing intent allows you to configure different next-hop resources for private and internet routing policies.
> https://learn.microsoft.com/en-us/azure/private-link/private-endpoint-overview | What is a private endpoint?
azurerm_private_endpoint | A private endpoint is a network interface that uses a private IP address from your virtual network.
> https://learn.microsoft.com/en-us/azure/dns/private-dns-privatednszone | Azure Private DNS Zone Overview
azurerm_private_dns_zone | By using private DNS zones, you can use your own custom domain names rather than the Azure-provided names available today.
> https://learn.microsoft.com/en-us/azure/dns/private-dns-virtual-network-links | What is a virtual network link subresource of Azure DNS private zones
azurerm_private_dns_zone_virtual_network_link | Once linked, VMs hosted in that virtual network can access the private DNS zone.
> https://learn.microsoft.com/en-us/azure/dns/dns-zones-records | DNS Zones and Records Overview
azurerm_private_dns_a_record | A record set (also known as a resource record set) is the collection of DNS records in a zone that have the same name and are of the same type.
> https://learn.microsoft.com/en-us/azure/dns/dns-private-resolver-overview | Azure DNS Private Resolver Overview
azurerm_private_dns_resolver | Azure DNS Private Resolver is a fully managed, highly available service that enables secure and seamless DNS resolution between Azure virtual networks and on-premises environments—without the need to deploy, manage, or patch custom DNS servers.
azurerm_private_dns_resolver_inbound_endpoint | An inbound endpoint enables name resolution from on-premises or other private locations through an IP address that's part of your private virtual network address space.
azurerm_private_dns_resolver_outbound_endpoint | An outbound endpoint enables conditional forwarding name resolution from Azure to on-premises, other cloud providers, or external DNS servers.
azurerm_private_dns_resolver_dns_forwarding_ruleset | A DNS forwarding ruleset is a group of up to 1,000 DNS forwarding rules that you can apply to one or more outbound endpoints or link to one or more virtual networks.
azurerm_private_dns_resolver_forwarding_rule | A DNS forwarding rule includes one or more target DNS servers that you use for conditional forwarding.
azurerm_private_dns_resolver_virtual_network_link | Virtual network links enable name resolution for virtual networks that are linked to an outbound endpoint with a DNS forwarding ruleset.
> https://learn.microsoft.com/en-us/azure/frontdoor/front-door-overview | Azure Front Door Overview
azurerm_cdn_frontdoor_profile | Azure Front Door is an advanced content delivery network (CDN) for the cloud.
> https://learn.microsoft.com/en-us/azure/frontdoor/endpoint | Endpoints in Azure Front Door
azurerm_cdn_frontdoor_endpoint | In Azure Front Door, an endpoint is a logical grouping of one or more routes associated with domain names.
> https://learn.microsoft.com/en-us/azure/frontdoor/origin | Origins and origin groups
azurerm_cdn_frontdoor_origin_group | An origin group in Azure Front Door refers to a set of origins that receives similar traffic for their application.
azurerm_cdn_frontdoor_origin | An origin refers to the application deployment that Azure Front Door retrieves contents from.
> https://learn.microsoft.com/en-us/azure/frontdoor/front-door-route-matching | How Requests Get Matched To a Route Configuration
azurerm_cdn_frontdoor_route | A route in Azure Front Door defines how traffic is handled when an incoming request arrives at the Azure Front Door edge.
> https://learn.microsoft.com/en-us/azure/web-application-firewall/afds/afds-overview | What Is Azure Web Application Firewall on Azure Front Door?
azurerm_cdn_frontdoor_firewall_policy azurerm_cdn_frontdoor_security_policy | You can configure a WAF policy and associate that policy to one or more Azure Front Door domains for protection.
> https://learn.microsoft.com/en-us/azure/virtual-machines/overview | Overview of virtual machines in Azure
azurerm_linux_virtual_machine azurerm_windows_virtual_machine | Azure virtual machines (VMs) are one of several types of on-demand, scalable computing resources that Azure offers.
> https://learn.microsoft.com/en-us/azure/virtual-machine-scale-sets/overview | Azure Virtual Machine Scale Sets overview
azurerm_linux_virtual_machine_scale_set | Azure Virtual Machine Scale Sets let you create and manage a group of load balanced virtual machines (VM) instances.
> https://learn.microsoft.com/en-us/azure/virtual-machines/auto-shutdown-vm | Auto-shutdown a VM
azurerm_dev_test_global_vm_shutdown_schedule | The auto-shutdown feature for Azure VMs can help reduce costs by shutting down the VMs during off hours when they aren't needed and automatically restarting them when they're needed again.
> https://learn.microsoft.com/en-us/azure/azure-monitor/autoscale/autoscale-overview | Autoscale in Azure Monitor
azurerm_monitor_autoscale_setting | Autoscale is a service that automatically adds and removes resources according to the load on your application.
> https://learn.microsoft.com/en-us/azure/app-service/overview-hosting-plans | Azure App Service Plans
azurerm_service_plan | An Azure App Service plan defines a set of compute resources for a web app to run.
> https://learn.microsoft.com/en-us/azure/app-service/overview | Overview of Azure App Service
azurerm_linux_web_app | Azure App Service is a platform that lets you run web applications, mobile back ends, and RESTful APIs without worrying about managing the underlying infrastructure.
> https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan | Azure Functions Flex Consumption plan hosting
azurerm_function_app_flex_consumption | Flex Consumption is a Linux-based Azure Functions hosting plan that builds on the Consumption pay for what you use serverless billing model.
> https://learn.microsoft.com/en-us/azure/container-registry/container-registry-intro | Introduction to Azure Container Registry
azurerm_container_registry | Azure Container Registry is a managed registry service based on the open-source Docker platform.
> https://learn.microsoft.com/en-us/azure/container-apps/environment | Azure Container Apps environments
azurerm_container_app_environment | A Container Apps environment is a secure boundary around one or more container apps and jobs.
> https://learn.microsoft.com/en-us/azure/container-apps/overview | Azure Container Apps overview
azurerm_container_app | Azure Container Apps is a serverless platform for running containerized applications without managing the underlying infrastructure.
> https://learn.microsoft.com/en-us/azure/aks/what-is-aks | What is Azure Kubernetes Service (AKS)?
azurerm_kubernetes_cluster | Azure Kubernetes Service (AKS) is a managed Kubernetes service for deploying and managing containerized applications.
> https://learn.microsoft.com/en-us/azure/aks/core-aks-concepts | Azure Kubernetes Service (AKS) Core Concepts
azurerm_kubernetes_cluster_node_pool | In AKS, nodes are grouped together into node pools.
> https://learn.microsoft.com/en-us/azure/storage/common/storage-account-overview | Storage Account Overview
azurerm_storage_account | A storage account contains all of your Azure Storage data objects: blobs, files, queues, and tables.
> https://learn.microsoft.com/en-us/azure/storage/blobs/storage-blobs-introduction | Introduction to Blob (object) Storage
azurerm_storage_container | A container organizes a set of blobs, similar to a directory in a file system.
> https://learn.microsoft.com/en-us/azure/storage/blobs/storage-blob-static-website | Static website hosting in Azure Storage
azurerm_storage_account_static_website | Because blob storage also provides static website hosting support, it's a great option in cases where you don't require a web server to render content.
> https://learn.microsoft.com/en-us/azure/storage/blobs/lifecycle-management-overview | Azure Blob Storage lifecycle management overview
azurerm_storage_management_policy | By using blob lifecycle management, customers can proactively optimize costs by implementing rule-based policies that automatically transition data to cooler tiers or expire it when it's no longer needed.
> https://learn.microsoft.com/en-us/azure/azure-sql/database/logical-servers | What is a server in Azure SQL Database?
azurerm_mssql_server | In Azure SQL Database, a server is a logical construct that acts as a central administrative point for a collection of databases.
> https://learn.microsoft.com/en-us/azure/azure-sql/database/sql-database-paas-overview | What is the Azure SQL Database service?
azurerm_mssql_database | Azure SQL Database is a fully managed service that has built-in high availability, backups, and other common maintenance operations.
> https://learn.microsoft.com/en-us/azure/azure-sql/database/failover-group-sql-db | Failover Groups Overview & Best Practices
azurerm_mssql_failover_group | A failover group is a named group of databases managed by a single logical server in Azure that can fail over as a unit to another Azure region in case all or some primary databases become unavailable due to an outage in the primary region.
> https://learn.microsoft.com/en-us/azure/postgresql/overview | What Is Azure Database for PostgreSQL flexible server?
azurerm_postgresql_flexible_server | Azure Database for PostgreSQL is a fully managed database service that gives you granular control and flexibility over database management functions and configuration settings.
> https://learn.microsoft.com/en-us/azure/postgresql/configure-maintain/concepts-servers | Server Concepts for Azure Database for PostgreSQL Flexible Server
azurerm_postgresql_flexible_server_database | A server in the Azure Database for PostgreSQL flexible server option is a central administrative point for multiple databases.
> https://learn.microsoft.com/en-us/azure/postgresql/security/security-entra-concepts | Microsoft Entra Authentication in Azure Database for PostgreSQL Flexible Server
azurerm_postgresql_flexible_server_active_directory_administrator | A Microsoft Entra administrator has the authority to manage both Microsoft Entra users and local password-based users.
> https://learn.microsoft.com/en-us/azure/cosmos-db/resource-model | Databases, containers, and items
azurerm_cosmosdb_account
azurerm_cosmosdb_sql_database | A database is simply a group of containers.
azurerm_cosmosdb_sql_container | An Azure Cosmos DB container is where data is stored.
> https://learn.microsoft.com/en-us/azure/cosmos-db/how-to-connect-role-based-access-control | Connect using role-based access control and Microsoft Entra ID
azurerm_cosmosdb_sql_role_assignment
> https://learn.microsoft.com/en-us/azure/service-bus-messaging/service-bus-messaging-overview | Introduction to Azure Service Bus Messaging
azurerm_servicebus_namespace | A namespace is a container for all messaging components, such as queues and topics.
> https://learn.microsoft.com/en-us/azure/service-bus-messaging/service-bus-queues-topics-subscriptions | Azure Service Bus Queues, Topics, and Subscriptions
azurerm_servicebus_queue | Queues offer First In, First Out (FIFO) message delivery to one or more competing consumers.
azurerm_servicebus_topic | In contrast to queues, topics and subscriptions provide a one-to-many form of communication in a publish and subscribe pattern.
azurerm_servicebus_subscription | Each published message is made available to each subscription registered with the topic.
> https://learn.microsoft.com/en-us/azure/key-vault/general/overview | Azure Key Vault Overview
azurerm_key_vault | Azure Key Vault can be used to Securely store and tightly control access to tokens, passwords, certificates, API keys, and other secrets…
> https://learn.microsoft.com/en-us/azure/key-vault/certificates/about-certificates | About Azure Key Vault certificates
azurerm_key_vault_certificate
> https://learn.microsoft.com/en-us/entra/identity/managed-identities-azure-resources/overview | Managed identities for Azure resources
azurerm_user_assigned_identity | You can use managed identities to authenticate to any resource that supports Microsoft Entra authentication, including your own applications.
> https://learn.microsoft.com/en-us/azure/role-based-access-control/overview | What is Azure role-based access control (Azure RBAC)?
azurerm_role_assignment | A role assignment is the process of attaching a role definition to a user, group, service principal, or managed identity at a particular scope for the purpose of granting access.
> https://learn.microsoft.com/en-us/azure/role-based-access-control/custom-roles | Azure custom roles
azurerm_role_definition | If the Azure built-in roles don't meet the specific needs of your organization, you can create your own custom roles.
> https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/lock-resources | Lock your Azure resources to protect your infrastructure
azurerm_management_lock | As an administrator, you can lock an Azure subscription, resource group, or resource to protect them from accidental user deletions and modifications.
> https://learn.microsoft.com/en-us/azure/azure-monitor/logs/log-analytics-workspace-overview | Log Analytics workspace overview
azurerm_log_analytics_workspace | A Log Analytics workspace is a data store into which you can collect any type of log data from all of your Azure and non-Azure resources and applications.
> https://learn.microsoft.com/en-us/azure/azure-monitor/logs/logs-data-export | Log Analytics Data Export Rules in Azure Monitor
azurerm_log_analytics_data_export_rule | Data export rules in a Log Analytics workspace let you continuously export data per selected tables.
> https://learn.microsoft.com/en-us/azure/azure-monitor/logs/save-query | Save a query in Azure Monitor Log Analytics
azurerm_log_analytics_saved_search | Log queries are requests in Azure Monitor that you can use to process and retrieve data in a Log Analytics workspace.
> https://learn.microsoft.com/en-us/azure/azure-monitor/app/app-insights-overview | Application Insights OpenTelemetry observability overview
azurerm_application_insights | Azure Monitor Application Insights is an application performance monitoring (APM) feature of Azure Monitor.
> https://learn.microsoft.com/en-us/azure/azure-monitor/visualize/workbooks-overview | Azure Workbooks overview
azurerm_application_insights_workbook | Workbooks combine text, log queries, metrics, and parameters into rich interactive reports.
> https://learn.microsoft.com/en-us/azure/azure-monitor/data-collection/diagnostic-settings | Diagnostic Settings in Azure Monitor
azurerm_monitor_diagnostic_setting | You can use diagnostic settings in Azure Monitor to collect resource logs and to send platform metrics and the activity log to various destinations.
> https://learn.microsoft.com/en-us/azure/azure-monitor/alerts/action-groups | Create and manage action groups in Azure Monitor
azurerm_monitor_action_group | To ensure timely response, you can attach action groups to these alerts, which are collections of notification preferences and automated actions.
> https://learn.microsoft.com/en-us/azure/azure-monitor/alerts/alerts-types | Types of Azure Monitor alerts
azurerm_monitor_metric_alert | A metric alert rule monitors a resource by evaluating conditions on the resource metrics at regular intervals.
azurerm_monitor_activity_log_alert | An activity log alert monitors a resource by checking the activity logs for a new activity log event that matches the defined conditions.
azurerm_monitor_scheduled_query_rules_alert_v2 | A log search alert rule monitors a resource by using a Log Analytics query to evaluate resource logs at a set frequency.
> https://learn.microsoft.com/en-us/azure/azure-monitor/data-collection/data-collection-endpoint-overview | Data collection endpoints in Azure Monitor
azurerm_monitor_data_collection_endpoint | A data collection endpoint (DCE) is an Azure resource that defines a unique set of endpoints related to data collection, configuration, and ingestion in Azure Monitor.
> https://learn.microsoft.com/en-us/azure/azure-monitor/data-collection/data-collection-rule-overview | Data Collection Rules in Azure Monitor
azurerm_monitor_data_collection_rule | Data collection rules (DCRs) provide a centralized Azure control plane for collection, processing, and routing in supported Azure Monitor data collection paths.
> https://learn.microsoft.com/en-us/azure/cost-management-billing/costs/tutorial-acm-create-budgets | Tutorial - Create and manage budgets
azurerm_consumption_budget_resource_group azurerm_consumption_budget_subscription azurerm_consumption_budget_management_group | Notifications are triggered when the budget thresholds are exceeded.
> https://learn.microsoft.com/en-us/azure/governance/policy/overview | Overview of Azure Policy
azurerm_policy_definition
azurerm_resource_group_policy_assignment azurerm_subscription_policy_assignment azurerm_management_group_policy_assignment | An assignment is a policy definition or initiative that was assigned to a specific scope.
azurerm_management_group_policy_set_definition | An initiative definition is a collection of policy definitions that are tailored toward achieving a singular overarching goal.
> https://learn.microsoft.com/en-us/azure/governance/policy/how-to/remediate-resources | Remediate non-compliant resources
azurerm_management_group_policy_remediation azurerm_subscription_policy_remediation | Resources that are non-compliant to policies with deployIfNotExists or modify effects can be put into a compliant state through Remediation.
> https://learn.microsoft.com/en-us/azure/governance/management-groups/overview | Organize your resources with management groups
azurerm_management_group azurerm_management_group_subscription_association | Management groups provide a governance scope above subscriptions.
> https://learn.microsoft.com/en-us/azure/backup/backup-azure-recovery-services-vault-overview | Overview of Recovery Services vaults
azurerm_recovery_services_vault | A Recovery Services vault is an entity that stores the backups and recovery points created over time.
> https://learn.microsoft.com/en-us/azure/backup/backup-azure-vms-introduction | About Azure VM backup
azurerm_backup_policy_vm azurerm_backup_protected_vm | Azure Backup provides independent and isolated backups to guard against unintended destruction of the data on your VMs.
> https://learn.microsoft.com/en-us/azure/defender-for-cloud/configure-email-notifications | Configure email notifications for alerts and attack paths
azurerm_security_center_contact | Microsoft Defender for Cloud lets you configure email notifications for alerts and attack paths.
> https://learn.microsoft.com/en-us/azure/defender-for-cloud/defender-for-cloud-introduction | Microsoft Defender for Cloud Overview
azurerm_security_center_subscription_pricing | Microsoft Defender for Cloud is a Cloud Native Application Protection Platform (CNAPP), which is a unified solution that combines multiple cloud security tools to protect applications across their entire lifecycle.
> https://learn.microsoft.com/en-us/azure/sentinel/overview | What is Microsoft Sentinel SIEM?
azurerm_sentinel_log_analytics_workspace_onboarding | Microsoft Sentinel is a cloud-native SIEM solution that delivers scalable, cost-efficient security across multicloud and multiplatform environments.
> https://learn.microsoft.com/en-us/azure/sentinel/fusion | Advanced multistage attack detection in Microsoft Sentinel
azurerm_sentinel_alert_rule_fusion | Fusion is enabled by default in Microsoft Sentinel, as an analytics rule called Advanced multistage attack detection.
> https://learn.microsoft.com/en-us/azure/sentinel/create-incidents-from-alerts | Create incidents from alerts in Microsoft Sentinel
azurerm_sentinel_alert_rule_ms_security_incident
> https://learn.microsoft.com/en-us/azure/sentinel/scheduled-rules-overview | Scheduled analytics rules in Microsoft Sentinel
azurerm_sentinel_alert_rule_scheduled | By far the most common type of analytics rule, Scheduled rules are based on Kusto queries that are configured to run at regular intervals and examine raw data from a defined "lookback" period.
> https://learn.microsoft.com/en-us/azure/sentinel/automate-incident-handling-with-automation-rules | Automate threat response in Microsoft Sentinel with automation rules
azurerm_sentinel_automation_rule | Automation rules are a way to centrally manage automation in Microsoft Sentinel, by allowing you to define and coordinate a small set of rules that can apply across different scenarios.
> https://learn.microsoft.com/en-us/azure/sentinel/connect-azure-active-directory | Send Microsoft Entra ID data to Microsoft Sentinel
azurerm_sentinel_data_connector_azure_active_directory | Microsoft Entra ID logs provide comprehensive information about users, applications, and networks accessing your Microsoft Entra tenant.
> https://learn.microsoft.com/en-us/azure/sentinel/connect-defender-for-cloud | Ingest Microsoft Defender for Cloud alerts into Microsoft Sentinel
azurerm_sentinel_data_connector_azure_security_center | The Microsoft Defender for Cloud connector allows you to ingest security alerts from Defender for Cloud into Microsoft Sentinel, so you can view, analyze, and respond to Defender alerts, and the incidents they generate, in a broader organizational threat context.
> https://learn.microsoft.com/en-us/azure/sentinel/understand-threat-intelligence | Threat intelligence
azurerm_sentinel_data_connector_microsoft_threat_intelligence | Cyber threat intelligence (CTI) is information that describes existing or potential threats to systems and users.
> https://learn.microsoft.com/en-us/azure/sentinel/watchlists | Use Watchlists to Correlate and Enrich Event Data in Microsoft Sentinel
azurerm_sentinel_watchlist azurerm_sentinel_watchlist_item | Watchlists in Microsoft Sentinel help security analysts efficiently correlate and enrich event data.
> https://learn.microsoft.com/en-us/entra/identity-platform/app-objects-and-service-principals | Apps & service principals in Microsoft Entra ID
azuread_application | An application object is used as a template or blueprint to create one or more service principal objects.
azuread_service_principal | A service principal is created in every tenant where the application is used.
> https://learn.microsoft.com/en-us/entra/workload-id/workload-identity-federation | Workload Identity Federation
azuread_application_federated_identity_credential | You use workload identity federation to configure a user-assigned managed identity or app registration in Microsoft Entra ID to trust tokens from an external identity provider (IdP), such as GitHub or Google.
> https://learn.microsoft.com/en-us/entra/identity-platform/permissions-consent-overview | Overview of permissions and consent in the Microsoft identity platform
azuread_app_role_assignment | Application permissions, also known as app roles, are used in the app-only access scenario, without a signed-in user present.
> https://learn.microsoft.com/en-us/entra/fundamentals/concept-learn-about-groups | Learn About Groups, Group Membership, and Access
azuread_group azuread_group_member | With Microsoft Entra groups, you can grant access and permissions to a group of users instead of to each individual user.
> https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html | What is Amazon VPC?
aws_vpc | With Amazon Virtual Private Cloud (Amazon VPC), you can launch AWS resources in a logically isolated virtual network that you've defined.
> https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html | Subnets for your VPC
aws_subnet | A subnet is a range of IP addresses in your VPC.
> https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html | Enable internet access for a VPC using an internet gateway
aws_internet_gateway | An internet gateway enables resources in your public subnets (such as EC2 instances) to connect to the internet if the resource has a public IPv4 address or an IPv6 address.
> https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html | NAT gateways
aws_nat_gateway | You can use a NAT gateway so that instances in a private subnet can connect to services outside your VPC but external services can't initiate a connection with those instances.
> https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/elastic-ip-addresses-eip.html | Elastic IP addresses
aws_eip | An Elastic IP address is a static IPv4 address designed for dynamic cloud computing.
> https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Route_Tables.html | Configure route tables
aws_route_table aws_route_table_association | A route table serves as the traffic controller for your virtual private cloud (VPC).
aws_route | Each route table contains a set of rules, called routes, that determine where network traffic from your subnet or gateway is directed.
> https://docs.aws.amazon.com/vpc/latest/userguide/RouteTables.html | Route table concepts
aws_default_route_table | Main route table—The route table that automatically comes with your VPC.
> https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html | Control traffic to your AWS resources using security groups
aws_security_group | A security group controls the traffic that is allowed to reach and leave the resources that it is associated with.
> https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html | Security group rules
aws_vpc_security_group_ingress_rule | The rules of a security group control the inbound traffic that's allowed to reach the resources that are associated with the security group.
aws_vpc_security_group_egress_rule
> https://docs.aws.amazon.com/vpc/latest/privatelink/concepts.html | AWS PrivateLink concepts
aws_vpc_endpoint | Consumers create VPC endpoints to connect to endpoint services and resources that are hosted by providers.
> https://docs.aws.amazon.com/vpc/latest/userguide/flow-logs.html | Logging IP traffic using VPC Flow Logs
aws_flow_log | VPC Flow Logs is a feature that enables you to capture information about the IP traffic going to and from network interfaces in your VPC.
> https://docs.aws.amazon.com/vpc/latest/userguide/managed-prefix-lists.html | Consolidate and manage network CIDR blocks with managed prefix lists
aws_ec2_managed_prefix_list | You can use prefix lists to make it easier to configure and maintain your security groups and route tables.
> https://docs.aws.amazon.com/vpc/latest/tgw/how-transit-gateways-work.html | How AWS Transit Gateway works
aws_ec2_transit_gateway | In AWS Transit Gateway, a transit gateway acts as a Regional virtual router for traffic flowing between your virtual private clouds (VPCs) and on-premises networks.
aws_ec2_transit_gateway_route_table aws_ec2_transit_gateway_route_table_association | Your transit gateway routes IPv4 and IPv6 packets between attachments using transit gateway route tables.
aws_ec2_transit_gateway_route | You can also add static routes to the transit gateway route tables.
aws_ec2_transit_gateway_route_table_propagation | You can configure these route tables to propagate routes from the route tables for the attached VPCs, VPN connections, and Direct Connect gateways.
> https://docs.aws.amazon.com/vpc/latest/tgw/tgw-vpc-attachments.html | Amazon VPC attachments in AWS Transit Gateway
aws_ec2_transit_gateway_vpc_attachment aws_ec2_transit_gateway_vpc_attachment_accepter | An Amazon Virtual Private Cloud (VPC) attachment to a transit gateway allows you to route traffic to and from one or more VPC subnets.
> https://docs.aws.amazon.com/network-firewall/latest/developerguide/what-is-aws-network-firewall.html | What is AWS Network Firewall?
aws_networkfirewall_firewall | With Network Firewall, you can filter traffic at the perimeter of your VPC.
> https://docs.aws.amazon.com/network-firewall/latest/developerguide/firewall-policies.html | Firewall policies in AWS Network Firewall
aws_networkfirewall_firewall_policy | An AWS Network Firewall firewall policy defines the monitoring and protection behavior for a firewall.
> https://docs.aws.amazon.com/network-firewall/latest/developerguide/rule-groups.html | Managing your own rule groups in AWS Network Firewall
aws_networkfirewall_rule_group | A Network Firewall rule group is a reusable set of criteria for inspecting and handling network traffic.
> https://docs.aws.amazon.com/network-firewall/latest/developerguide/firewall-logging.html | Logging network traffic from AWS Network Firewall
aws_networkfirewall_logging_configuration | Logging gives you detailed information about network traffic, including the time that the stateful engine received a packet, detailed information about the packet, and any stateful rule action taken against the packet.
> https://docs.aws.amazon.com/elasticloadbalancing/latest/application/introduction.html | What is an Application Load Balancer?
aws_lb | Elastic Load Balancing automatically distributes your incoming traffic across multiple targets, such as EC2 instances, containers, and IP addresses, in one or more Availability Zones.
aws_lb_listener | A listener checks for connection requests from clients, using the protocol and port that you configure.
aws_lb_target_group | Each target group routes requests to one or more registered targets, such as EC2 instances, using the protocol and port number that you specify.
> https://docs.aws.amazon.com/waf/latest/developerguide/web-acl.html | Configuring protection in AWS WAF
aws_wafv2_web_acl | A protection pack (web ACL) gives you fine-grained control over all of the HTTP(S) web requests that your protected resource responds to.
aws_wafv2_web_acl_association | After you define a protection pack (web ACL), you can associate it with your resources to begin providing protection for them.
> https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html | What is Amazon CloudFront?
aws_cloudfront_distribution | Amazon CloudFront is a web service that speeds up distribution of your static and dynamic web content…
> https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html | Restrict access to an Amazon S3 origin
aws_cloudfront_origin_access_control | OAC helps you secure your origins, such as Amazon S3.
> https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/modifying-response-headers.html | Add or remove HTTP headers in CloudFront responses with a policy
aws_cloudfront_response_headers_policy | You can configure CloudFront to modify the HTTP headers in the responses that it sends to viewers (web browsers and other clients).
> https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/hosted-zones-working-with.html | Working with hosted zones
aws_route53_zone | A hosted zone is a container for records.
> https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/rrsets-working-with.html | Working with records
aws_route53_record | After you create a hosted zone for your domain, such as example.com, you create records to tell the Domain Name System (DNS) how you want traffic to be routed for that domain.
> https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/dns-failover.html | Creating Amazon Route 53 health checks
aws_route53_health_check | Amazon Route 53 health checks monitor the health and performance of your web applications, web servers, and other resources.
> https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resolver.html | What is Route 53 VPC Resolver?
aws_route53_resolver_endpoint | Through Resolver endpoints and conditional forwarding rules, you can resolve DNS queries between your on-premises resources and VPCs to create a hybrid cloud setup over VPN or Direct Connect (DX).
> https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/concepts.html | What is Amazon EC2?
aws_instance | An EC2 instance is a virtual server in the AWS Cloud.
> https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-launch-templates.html | Store instance launch parameters in Amazon EC2 launch templates
aws_launch_template | You can use an Amazon EC2 launch template to store instance launch parameters so that you don't have to specify them every time you launch an Amazon EC2 instance.
> https://docs.aws.amazon.com/autoscaling/ec2/userguide/auto-scaling-groups.html | Auto Scaling groups
aws_autoscaling_group | An Auto Scaling group contains a collection of EC2 instances that are treated as a logical grouping for the purposes of automatic scaling and management.
> https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scale-based-on-demand.html | Dynamic scaling for Amazon EC2 Auto Scaling
aws_autoscaling_policy | Dynamic scaling scales the capacity of your Auto Scaling group as traffic changes occur.
> https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_use_switch-role-ec2_instance-profiles.html | Use instance profiles
aws_iam_instance_profile | Use an instance profile to pass an IAM role to an EC2 instance.
> https://docs.aws.amazon.com/AmazonECS/latest/developerguide/clusters.html | Amazon ECS clusters
aws_ecs_cluster | An Amazon ECS cluster is a logical grouping of tasks or services that provides the infrastructure capacity for your containerized applications.
> https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definitions.html | Amazon ECS task definitions
aws_ecs_task_definition
> https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html | Amazon ECS services
aws_ecs_service | You can use an Amazon ECS service to run and maintain a specified number of instances of a task definition simultaneously in an Amazon ECS cluster.
> https://docs.aws.amazon.com/autoscaling/application/userguide/what-is-application-auto-scaling.html | What is Application Auto Scaling?
aws_appautoscaling_target aws_appautoscaling_policy | Application Auto Scaling allows you to automatically scale your scalable resources according to conditions that you define.
> https://docs.aws.amazon.com/AmazonECR/latest/userguide/Repositories.html | Amazon ECR private repositories
aws_ecr_repository | An Amazon ECR private repository contains your Docker images, Open Container Initiative (OCI) images, and OCI compatible artifacts.
> https://docs.aws.amazon.com/AmazonECR/latest/userguide/repository-policies.html | Private repository policies in Amazon ECR
aws_ecr_repository_policy | Resource-based permissions let you specify which users or roles have access to a repository and what actions they can perform on the repository.
> https://docs.aws.amazon.com/AmazonECR/latest/userguide/LifecyclePolicies.html | Automate the cleanup of images by using lifecycle policies in Amazon ECR
aws_ecr_lifecycle_policy | A lifecycle policy consists of one or more rules that determine which images in a repository should be expired.
> https://docs.aws.amazon.com/eks/latest/userguide/what-is-eks.html | What is Amazon EKS?
aws_eks_cluster | Amazon Elastic Kubernetes Service (EKS) provides a fully managed Kubernetes service that eliminates the complexity of operating Kubernetes clusters.
> https://docs.aws.amazon.com/eks/latest/userguide/managed-node-groups.html | Simplify node lifecycle with managed node groups
aws_eks_node_group | Amazon EKS managed node groups automate the provisioning and lifecycle management of nodes (Amazon EC2 instances) for Amazon EKS Kubernetes clusters.
> https://docs.aws.amazon.com/eks/latest/userguide/eks-add-ons.html | Amazon EKS add-ons
aws_eks_addon | An add-on is software that provides supporting operational capabilities to Kubernetes applications, but is not specific to the application.
> https://docs.aws.amazon.com/lambda/latest/dg/welcome.html | What is AWS Lambda?
aws_lambda_function | With Lambda, you can run code without provisioning or managing servers.
> https://docs.aws.amazon.com/lambda/latest/dg/configuration-aliases.html | Create an alias for a Lambda Event Function
aws_lambda_alias | A Lambda alias is a pointer to a function version that you can update.
> https://docs.aws.amazon.com/lambda/latest/dg/access-control-resource-based.html | Working with resource-based policies in Lambda
aws_lambda_permission | With resource-based permissions policies, you can grant other AWS accounts, users, organizations, and AWS services access to your Lambda Event Functions.
> https://docs.aws.amazon.com/lambda/latest/dg/invocation-eventsourcemapping.html | How Lambda processes records from stream and queue-based event sources
aws_lambda_event_source_mapping | An event source mapping is a Lambda resource that reads items from stream and queue-based services and invokes a function with batches of records.
> https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api.html | API Gateway HTTP APIs
aws_apigatewayv2_api | You can use HTTP APIs to send requests to AWS Lambda functions or to any routable HTTP endpoint.
> https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-routes.html | Create routes for HTTP APIs in API Gateway
aws_apigatewayv2_route | Routes direct incoming API requests to backend resources.
> https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations.html | Create integrations for HTTP APIs in API Gateway
aws_apigatewayv2_integration | Integrations connect a route to backend resources.
> https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-stages.html | Stages for HTTP APIs in API Gateway
aws_apigatewayv2_stage | An API stage is a logical reference to a lifecycle state of your API (for example, dev, prod, beta, or v2).
> https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-access-control.html | Control and manage access to HTTP APIs in API Gateway
aws_apigatewayv2_authorizer | Lambda authorizers use Lambda functions to control access to APIs.
> https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools.html | Authenticating users with Amazon Cognito user pools
aws_cognito_user_pool | An Amazon Cognito user pool is a user directory for web and mobile app authentication and authorization.
> https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-client-apps.html | Application-specific settings with app clients
aws_cognito_user_pool_client | A user pool app client is a configuration within a user pool that interacts with one mobile or web application that authenticates with Amazon Cognito.
> https://docs.aws.amazon.com/AmazonS3/latest/userguide/UsingBucket.html | General purpose buckets overview
aws_s3_bucket | To upload your data (photos, videos, documents, etc.) to Amazon S3, you must first create an S3 bucket in one of the AWS Regions.
> https://docs.aws.amazon.com/AmazonS3/latest/userguide/bucket-policies.html | Bucket policies for Amazon S3
aws_s3_bucket_policy | A bucket policy is a resource-based policy that you can use to grant access permissions to your Amazon S3 bucket and the objects in it.
> https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html | Blocking public access to your Amazon S3 storage
aws_s3_bucket_public_access_block | The Amazon S3 Block Public Access feature provides settings for access points, buckets, accounts, and AWS Organizations to help you manage public access to Amazon S3 resources.
> https://docs.aws.amazon.com/AmazonS3/latest/userguide/about-object-ownership.html | Controlling ownership of objects and disabling ACLs for your bucket
aws_s3_bucket_ownership_controls | S3 Object Ownership is an Amazon S3 bucket-level setting that you can use to control ownership of objects uploaded to your bucket and to disable or enable access control lists (ACLs).
> https://docs.aws.amazon.com/AmazonS3/latest/userguide/Versioning.html | Retaining multiple versions of objects with S3 Versioning
aws_s3_bucket_versioning | You can use the S3 Versioning feature to preserve, retrieve, and restore every version of every object stored in your buckets.
> https://docs.aws.amazon.com/AmazonS3/latest/userguide/bucket-encryption.html | Setting default server-side encryption behavior for Amazon S3 buckets
aws_s3_bucket_server_side_encryption_configuration | Amazon S3 now applies server-side encryption with Amazon S3 managed keys (SSE-S3) as the base level of encryption for every bucket in Amazon S3.
> https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lifecycle-mgmt.html | Managing the lifecycle of objects
aws_s3_bucket_lifecycle_configuration | S3 Lifecycle helps you store objects cost effectively throughout their lifecycle by transitioning them to lower-cost storage classes, or, deleting expired objects on your behalf.
> https://docs.aws.amazon.com/AmazonS3/latest/userguide/replication.html | Replicating objects within and across Regions
aws_s3_bucket_replication_configuration | You can use replication to enable automatic, asynchronous copying of objects across Amazon S3 buckets.
> https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.CoreComponents.html | Core components of Amazon DynamoDB
aws_dynamodb_table | A table is a collection of items, and each item is a collection of attributes.
> https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Overview.DBInstance.html | Amazon RDS DB instances
aws_db_instance | A DB instance is an isolated database environment running in the cloud.
> https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html | Working with a DB instance in a VPC
aws_db_subnet_group | A DB subnet group is a collection of subnets (typically private) that you create in a VPC and that you then designate for your DB instances.
> https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/Aurora.Overview.html | Amazon Aurora DB clusters
aws_rds_cluster | An Amazon Aurora DB cluster consists of one or more DB instances and a cluster volume that manages the data for those DB instances.
aws_rds_cluster_instance | Each Aurora DB cluster has one primary DB instance.
> https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/aurora-global-database.html | Using Amazon Aurora Global Database
aws_rds_global_cluster | An Aurora global database consists of one primary AWS Region where your data is written, and up to 10 read-only secondary AWS Regions.
> https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/welcome.html | What is Amazon Simple Queue Service?
aws_sqs_queue | Amazon Simple Queue Service (Amazon SQS) offers a secure, durable, and available hosted queue that lets you integrate and decouple distributed software systems and components.
> https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-using-identity-based-policies.html | Using policies with Amazon SQS
aws_sqs_queue_policy
> https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html | Using dead-letter queues in Amazon SQS
aws_sqs_queue_redrive_allow_policy | The redrive allow policy specifies which source queues can access the dead-letter queue.
> https://docs.aws.amazon.com/sns/latest/dg/welcome.html | What is Amazon SNS?
aws_sns_topic | Publishers communicate asynchronously with subscribers by sending messages to a topic, which is a logical access point and communication channel.
aws_sns_topic_subscription | Subscribers to an SNS topic can receive messages through different endpoints, depending on their use case, such as:…
> https://docs.aws.amazon.com/sns/latest/dg/sns-access-policy-use-cases.html | Example cases for Amazon SNS access control
aws_sns_topic_policy | Amazon SNS doesn't automatically grant a default policy that allows other AWS services or accounts to access newly created topics.
> https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-event-bus.html | Amazon EventBridge event bus (default and Classic)
aws_cloudwatch_event_bus | A Classic event bus is a router that receives events and delivers them to zero or more destinations, or targets.
> https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-rules.html | Rules in Amazon EventBridge
aws_cloudwatch_event_rule | A rule specifies which events to send to which targets for processing.
> https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-targets.html | Event bus targets in Amazon EventBridge
aws_cloudwatch_event_target | A target is a resource or endpoint that EventBridge sends an event to when the event matches the event pattern defined for a rule.
> https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/CloudWatchLogsConcepts.html | Amazon CloudWatch Logs concepts
aws_cloudwatch_log_group | Log groups define groups of log streams that share the same retention, monitoring, and access control settings.
> https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/CloudWatch_Alarms.html | Using Amazon CloudWatch alarms
aws_cloudwatch_metric_alarm | You can create alarms that watch metrics and send notifications or automatically make changes to the resources you are monitoring when a threshold is breached.
> https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/CloudWatch_Dashboards.html | Using Amazon CloudWatch dashboards
aws_cloudwatch_dashboard | Dashboards help you to monitor your resources in a single view, even those resources that are spread across different Regions.
> https://docs.aws.amazon.com/awscloudtrail/latest/userguide/cloudtrail-user-guide.html | What Is AWS CloudTrail?
aws_cloudtrail | AWS CloudTrail is an AWS service that helps you enable operational and risk auditing, governance, and compliance of your AWS account.
> https://docs.aws.amazon.com/kms/latest/developerguide/concepts.html | AWS KMS keys
aws_kms_key
> https://docs.aws.amazon.com/kms/latest/developerguide/kms-alias.html | Aliases in AWS KMS
aws_kms_alias | An alias is a friendly name for a AWS KMS key.
> https://docs.aws.amazon.com/kms/latest/developerguide/key-policies.html | Key policies in AWS KMS
aws_kms_key_policy | Key policies are the primary way to control access to KMS keys.
> https://docs.aws.amazon.com/secretsmanager/latest/userguide/intro.html | What is AWS Secrets Manager?
aws_secretsmanager_secret | AWS Secrets Manager helps you manage, retrieve, and rotate database credentials, application credentials, OAuth tokens, API keys, and other secrets throughout their lifecycles.
> https://docs.aws.amazon.com/systems-manager/latest/userguide/systems-manager-parameter-store.html | AWS Systems Manager Parameter Store
aws_ssm_parameter | A parameter is any piece of data stored in Parameter Store, such as a block of text, a list of names, an AMI ID, a license key, and so on.
> https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles.html | IAM roles
aws_iam_role | An IAM role is an IAM identity that you can create in your account that has specific permissions.
> https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies.html | Policies and permissions in AWS Identity and Access Management
aws_iam_role_policy aws_iam_policy | A policy is an object in AWS that, when associated with an identity or resource, defines their permissions.
aws_iam_role_policy_attachment | Manage access in AWS by creating policies and attaching them to IAM identities (users, groups of users, or roles) or AWS resources.
aws_iam_policy_document | Most policies are stored in AWS as JSON documents.
> https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_providers_oidc.html | OIDC federation
aws_iam_openid_connect_provider | With OIDC federation, you don't need to create custom sign-in code or manage your own user identities.
> https://docs.aws.amazon.com/IAM/latest/UserGuide/what-is-access-analyzer.html | Using AWS Identity and Access Management Access Analyzer
aws_accessanalyzer_analyzer | IAM Access Analyzer helps you identify the resources in your organization and accounts, such as Amazon S3 buckets or IAM roles, shared with an external entity.
> https://docs.aws.amazon.com/guardduty/latest/ug/what-is-guardduty.html | What is Amazon GuardDuty?
aws_guardduty_detector | Amazon GuardDuty is a threat detection service that continuously monitors, analyzes, and processes AWS data sources and logs in your AWS environment.
> https://docs.aws.amazon.com/guardduty/latest/ug/guardduty_organizations.html | Managing GuardDuty accounts with AWS Organizations
aws_guardduty_organization_admin_account aws_guardduty_organization_configuration | In an AWS organization, the management account can designate any account within this organization as the delegated GuardDuty administrator account.
> https://docs.aws.amazon.com/securityhub/latest/userguide/designate-orgs-admin-account.html | Integrating Security Hub CSPM with AWS Organizations
aws_securityhub_organization_admin_account | To integrate AWS Security Hub CSPM and AWS Organizations, you create an organization in Organizations and use the organization management account to designate a delegated Security Hub CSPM administrator account.
> https://docs.aws.amazon.com/securityhub/latest/userguide/accounts-orgs-auto-enable.html | Automatically enabling Security Hub CSPM in new organization accounts
aws_securityhub_organization_configuration | The delegated administrator account can automatically add new accounts as members and enable Security Hub CSPM in these accounts when they join the organization.
> https://docs.aws.amazon.com/config/latest/developerguide/aggregate-data.html | Multi-Account Multi-Region Data Aggregation for AWS Config
aws_config_configuration_aggregator | Aggregators provide a read-only view into the source accounts and Regions that the aggregator is authorized to view by replicating data from the source accounts into the aggregator account.
> https://docs.aws.amazon.com/organizations/latest/userguide/orgs_getting-started_concepts.html | Terminology and concepts for AWS Organizations
aws_organizations_organization | An organization is a collection of AWS accounts that you can manage centrally and organize into a hierarchical, tree-like structure with a root at the top and organizational units nested under the root.
aws_organizations_organizational_unit | An organizational unit (OU) is a group of AWS accounts within an organization.
> https://docs.aws.amazon.com/organizations/latest/userguide/orgs_manage_policies_scps.html | Service control policies (SCPs)
aws_organizations_policy | SCPs offer central control over the maximum available permissions for the IAM users and IAM roles in your organization.
> https://docs.aws.amazon.com/organizations/latest/userguide/orgs_policies_attach.html | Attaching organization policies with AWS Organizations
aws_organizations_policy_attachment | A policy defines the controls that you want to apply to a group of AWS accounts.
> https://docs.aws.amazon.com/aws-backup/latest/devguide/vaults.html | Backup vaults
aws_backup_vault | In AWS Backup, a backup vault is a container that stores and organizes your backups.
> https://docs.aws.amazon.com/aws-backup/latest/devguide/create-a-vault-access-policy.html | Vault access policies
aws_backup_vault_policy | Assigning policies allows you to do things like grant access to users to create backup plans and on-demand backups, but limit their ability to delete recovery points after they're created.
> https://docs.aws.amazon.com/aws-backup/latest/devguide/vault-lock.html | AWS Backup Vault Lock
aws_backup_vault_lock_configuration | AWS Backup Vault Lock is an optional feature of a backup vault, which can be helpful in giving you additional security and control over your backup vaults.
> https://docs.aws.amazon.com/aws-backup/latest/devguide/manage-cross-account.html | Managing AWS Backup resources across multiple AWS accounts
aws_backup_global_settings | You can use the cross-account management feature in AWS Backup to manage and monitor your backup, restore, and copy jobs across AWS accounts that you configure with AWS Organizations.
> https://docs.aws.amazon.com/ram/latest/userguide/getting-started-terms-and-concepts.html | Terms and concepts for AWS RAM
aws_ram_resource_share aws_ram_resource_association | You share resources using AWS RAM by creating a resource share.
aws_ram_principal_association | After you use AWS RAM to create a resource share, the principals specified in the resource share can be granted access to the share's resources.
> https://docs.aws.amazon.com/glue/latest/dg/define-database.html | Creating databases
aws_glue_catalog_database | Databases are used to organize metadata tables in the AWS Glue…
> https://docs.aws.amazon.com/glue/latest/dg/add-crawler.html | Using crawlers to populate the Data Catalog
aws_glue_crawler | You can use an AWS Glue crawler to populate the AWS Glue Data Catalog with databases and tables.
> https://docs.aws.amazon.com/glue/latest/dg/console-security-configurations.html | Managing security configurations on the AWS Glue console
aws_glue_security_configuration | A security configuration in AWS Glue contains the properties that are needed when you write encrypted data.
> https://docs.aws.amazon.com/athena/latest/ug/workgroups-manage-queries-control-costs.html | Use workgroups to control query access and costs
aws_athena_workgroup | You can use Athena workgroups to separate workloads, control team access, enforce configuration, and track query metrics and control costs.
> https://docs.aws.amazon.com/vpc-lattice/latest/ug/what-is-vpc-lattice.html | What is Amazon VPC Lattice?
aws_vpclattice_service_network | Clients and services that are associated with the same service network can communicate with each other if they are authorized to do so.
aws_vpclattice_service | A VPC Lattice service has the following components: target groups, listeners, and rules.
aws_vpclattice_listener | A process that checks for connection requests, and routes them to targets in a target group.
aws_vpclattice_listener_rule | Rules determines how the listener routes client requests.
aws_vpclattice_target_group aws_vpclattice_target_group_attachment | A collection of resources, also known as targets, that run your application or service.
aws_vpclattice_auth_policy | Fine-grained authorization policies that can be used to define access to services.
> https://docs.aws.amazon.com/vpc-lattice/latest/ug/service-network-associations.html | Manage the associations for a VPC Lattice service network
aws_vpclattice_service_network_service_association | When you associate a service or a resource configuration with the service network, it enables clients in VPCs connected to the service network, to make requests to the service and resource configuration.
aws_vpclattice_service_network_vpc_association | When you connect a VPC with the service network, it enables all the targets within that VPC to be clients and communicate with other services and resource configurations in the service network.
> https://docs.aws.amazon.com/vpc-lattice/latest/ug/monitoring-access-logs.html | Access logs for Amazon VPC Lattice
aws_vpclattice_access_log_subscription | Access logs capture detailed information about your VPC Lattice services and resource configurations.
> https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-regions-availability-zones.html | Regions and Zones
aws_availability_zones | Availability Zones are multiple, isolated locations within each Region.
> https://docs.aws.amazon.com/STS/latest/APIReference/API_GetCallerIdentity.html | GetCallerIdentity
aws_caller_identity | Returns details about the IAM user or role whose credentials are used to call the operation.
> https://docs.aws.amazon.com/IAM/latest/UserGuide/reference-arns.html | Identify AWS resources with Amazon Resource Names (ARNs)
aws_partition | A partition is a group of AWS Regions.
> https://docs.cloud.google.com/resource-manager/docs/cloud-platform-resource-hierarchy | About resource hierarchy
google_project | The project resource is the fundamental organizing entity.
google_folder | Folder resources are an optional grouping mechanism between organization resources and project resources.
> https://docs.cloud.google.com/service-usage/docs/enable-disable | Enable and disable services
google_project_service | You can use Service Usage to enable or disable any available service for your Google Cloud projects.
> https://docs.cloud.google.com/vpc/docs/vpc | VPC networks
google_compute_network | A Virtual Private Cloud (VPC) network is a virtual version of a physical network…
google_compute_subnetwork
> https://docs.cloud.google.com/firewall/docs/firewalls | VPC firewall rules
google_compute_firewall | VPC firewall rules let you allow or deny connections to or from virtual machine (VM) instances in your VPC network.
> https://docs.cloud.google.com/firewall/docs/firewall-policies | Hierarchical firewall policies
google_compute_firewall_policy google_compute_firewall_policy_rule google_compute_firewall_policy_association | Hierarchical firewall policies let you create and enforce a consistent firewall policy across your organization.
> https://docs.cloud.google.com/firewall/docs/network-firewall-policies | Global network firewall policies
google_compute_network_firewall_policy google_compute_network_firewall_policy_rule google_compute_network_firewall_policy_association | Global network firewall policies are container resources for firewall rules.
> https://docs.cloud.google.com/vpc/docs/routes | Routes
google_compute_route | In a VPC network, a route consists of a single destination prefix in CIDR format and a single next hop.
> https://docs.cloud.google.com/network-connectivity/docs/router/concepts/overview | Cloud Router overview
google_compute_router google_compute_router_interface google_compute_router_peer | Cloud Router uses routes received from BGP peers and custom learned routes to create dynamic routes in VPC networks.
> https://docs.cloud.google.com/nat/docs/overview | Cloud NAT overview
google_compute_router_nat | Cloud NAT provides network address translation (NAT) for outbound traffic to the internet…
> https://docs.cloud.google.com/network-connectivity/docs/vpn/concepts/overview | Cloud VPN overview
google_compute_ha_vpn_gateway google_compute_external_vpn_gateway google_compute_vpn_tunnel | Cloud VPN securely extends your peer network to your Virtual Private Cloud (VPC) network…
> https://docs.cloud.google.com/compute/docs/ip-addresses | IP addresses
google_compute_address google_compute_global_address
> https://docs.cloud.google.com/vpc/docs/shared-vpc | Shared VPC
google_compute_shared_vpc_host_project | A host project contains one or more Shared VPC networks.
google_compute_shared_vpc_service_project | A service project is any project that has been attached to a host project by a Shared VPC Admin.
> https://docs.cloud.google.com/vpc/docs/private-services-access | Private services access
google_service_networking_connection | Private services access lets you reach VPC-hosted services…
> https://docs.cloud.google.com/network-connectivity/docs/network-connectivity-center/concepts/overview | NCC overview
google_network_connectivity_hub | An NCC hub is a global resource to which you attach spokes.
google_network_connectivity_spoke | A spoke represents one or more Google Cloud network resources that are connected to a hub.
> https://docs.cloud.google.com/load-balancing/docs/forwarding-rule-concepts | Forwarding rules overview
google_compute_forwarding_rule google_compute_global_forwarding_rule | A forwarding rule specifies how to route network traffic to the backend services of a load balancer.
> https://docs.cloud.google.com/load-balancing/docs/target-proxies | Target proxies overview
google_compute_target_http_proxy google_compute_target_https_proxy google_compute_region_target_https_proxy | Target proxies terminate incoming connections from clients…
> https://docs.cloud.google.com/load-balancing/docs/url-map-concepts | URL maps overview
google_compute_url_map google_compute_region_url_map | Configure URL maps to route HTTP(S) requests to backend services or backend buckets.
> https://docs.cloud.google.com/load-balancing/docs/backend-service | Backend services overview
google_compute_backend_service google_compute_region_backend_service | A backend service defines how Cloud Load Balancing distributes traffic.
> https://docs.cloud.google.com/load-balancing/docs/https/ext-load-balancer-backend-buckets | Set up a classic Application Load Balancer with Cloud Storage buckets
google_compute_backend_bucket
> https://docs.cloud.google.com/load-balancing/docs/negs | Network endpoint groups overview
google_compute_region_network_endpoint_group | A network endpoint group (NEG) is a configuration object that specifies a group of backend endpoints or services.
> https://docs.cloud.google.com/load-balancing/docs/ssl-certificates | SSL certificates overview
google_compute_managed_ssl_certificate | Google-managed SSL certificates are certificates that Google Cloud obtains, manages, and renews automatically.
> https://docs.cloud.google.com/load-balancing/docs/ssl-policies-concepts | SSL policies overview
google_compute_ssl_policy | SSL policies affect connections between clients and the load balancer…
> https://docs.cloud.google.com/armor/docs/security-policy-overview | Security policy overview
google_compute_security_policy | Cloud Armor security policies help protect your application by providing Layer 7 filtering.
> https://docs.cloud.google.com/load-balancing/docs/health-check-concepts | Health checks overview
google_compute_health_check google_compute_region_health_check | Google Cloud health checks are implemented by dedicated software tasks that connect to backends.
> https://docs.cloud.google.com/compute/docs/instances | Compute Engine instances
google_compute_instance | A Compute Engine instance can be either a virtual machine (VM) or bare metal instance…
> https://docs.cloud.google.com/compute/docs/instance-templates | Instance templates
google_compute_instance_template
> https://docs.cloud.google.com/compute/docs/instance-groups | Instance groups
google_compute_region_instance_group_manager | An instance group is a collection of virtual machine (VM) instances that you can manage as a single entity.
> https://docs.cloud.google.com/compute/docs/autoscaler | Autoscaling groups of instances
google_compute_region_autoscaler | Autoscaling helps your apps gracefully handle increases in traffic and reduce costs when the need for resources is lower.
> https://docs.cloud.google.com/run/docs/overview/what-is-cloud-run | What is Cloud Run
google_cloud_run_v2_service | You can deploy code written in any programming language on Cloud Run if you can build a container image from it.
> https://docs.cloud.google.com/kubernetes-engine/docs/concepts/kubernetes-engine-overview | GKE overview
google_container_cluster | GKE is a managed implementation of the Kubernetes open source container orchestration platform.
> https://docs.cloud.google.com/kubernetes-engine/docs/concepts/node-pools | About node pools
google_container_node_pool | A node pool is a group of nodes within a Standard cluster that all have the same configuration.
> https://docs.cloud.google.com/artifact-registry/docs/overview | Artifact Registry overview
google_artifact_registry_repository | Artifact Registry provides a single location for storing and managing your packages and Docker container images.
> https://docs.cloud.google.com/storage/docs/buckets | About Cloud Storage buckets
google_storage_bucket | Buckets are the basic containers that let you store and organize your data in Cloud Storage.
> https://docs.cloud.google.com/storage/docs/objects | About Cloud Storage objects
google_storage_bucket_object | Objects are the individual pieces of data that you store in Cloud Storage buckets.
> https://docs.cloud.google.com/sql/docs/introduction | Cloud SQL overview
google_sql_database_instance | Cloud SQL is a fully managed relational database service for MySQL, PostgreSQL, and SQL Server.
google_sql_database google_sql_user | Cloud SQL lets you create and delete databases and database users, but it isn't a database administration tool.
> https://docs.cloud.google.com/memorystore/docs/redis/memorystore-for-redis-overview | Memorystore for Redis overview
google_redis_instance | Memorystore for Redis provides a fully-managed service that is powered by the Redis in-memory data store…
> https://docs.cloud.google.com/bigquery/docs/datasets-intro | Introduction to datasets
google_bigquery_dataset | Datasets are top-level containers that are used to organize and control access to your tables and views.
> https://docs.cloud.google.com/bigquery/docs/tables-intro | Introduction to tables
google_bigquery_table | BigQuery tables let you store and query your data as individual records organized in rows…
> https://docs.cloud.google.com/pubsub/docs/overview | What is Pub/Sub?
google_pubsub_topic google_pubsub_subscription | Pub/Sub is an asynchronous and scalable messaging service…
> https://docs.cloud.google.com/secret-manager/docs/overview | Secret Manager overview
google_secret_manager_secret | A secret is a global resource that contains a collection of metadata and secret versions.
google_secret_manager_secret_version | A secret version stores the actual secret data, such as API keys, passwords, or certificates.
> https://docs.cloud.google.com/kms/docs/resource-hierarchy | Cloud KMS resources
google_kms_key_ring | A key ring organizes keys in a specific Google Cloud location and lets you manage access control on groups of keys.
google_kms_crypto_key | A Cloud KMS key is a named object containing one or more key versions, along with metadata for the key.
> https://docs.cloud.google.com/iam/docs/service-account-overview | Service accounts overview
google_service_account | Service accounts can act as identities for workloads, which lets you grant the workloads access to Google Cloud resources.
> https://docs.cloud.google.com/iam/docs/overview | IAM overview
google_compute_subnetwork_iam_member google_cloud_run_v2_service_iam_member google_artifact_registry_repository_iam_member google_storage_bucket_iam_member google_bigquery_dataset_iam_member google_pubsub_topic_iam_member google_pubsub_subscription_iam_member google_secret_manager_secret_iam_member google_kms_crypto_key_iam_member google_project_iam_member google_organization_iam_member google_logging_log_view_iam_member | IAM is a tool to manage fine-grained authorization for Google Cloud.
> https://docs.cloud.google.com/logging/docs/audit/configure-data-access | Enable Data Access audit logs
google_organization_iam_audit_config | Data Access audit logs are disabled by default for all services except some BigQuery services.
> https://docs.cloud.google.com/dns/docs/zones/zones-overview | DNS zones overview
google_dns_managed_zone | Cloud DNS supports different types of public and private zones.
> https://docs.cloud.google.com/dns/docs/records-overview | DNS records overview
google_dns_record_set | A record is a mapping between a DNS resource and a domain name.
> https://docs.cloud.google.com/dns/docs/server-policies-overview | DNS server policies
google_dns_policy | A DNS server policy lets you configure which DNS servers to use when resolving domain names for your Google Cloud resources.
> https://docs.cloud.google.com/logging/docs/routing/overview | Route log entries
google_logging_project_bucket_config google_logging_linked_dataset google_logging_project_cmek_settings
google_logging_project_sink google_logging_folder_sink google_logging_organization_sink | When a log sink receives a log entry, it determines whether to ignore or route the log entry to the sink's destination.
> https://docs.cloud.google.com/logging/docs/logs-views | Configure log views on a log bucket
google_logging_log_view | Log views let you grant a user access to only a subset of the logs stored in a log bucket.
> https://docs.cloud.google.com/logging/docs/logs-based-metrics | Log-based metrics overview
google_logging_metric | Log-based metrics are Cloud Monitoring metrics that are derived from the content of log entries.
> https://docs.cloud.google.com/monitoring/alerts | Alerting overview
google_monitoring_alert_policy | An alerting policy describes the circumstances under which you want to be alerted…
google_monitoring_notification_channel | A notification channel defines how you receive notifications when Monitoring creates an alert.
> https://docs.cloud.google.com/monitoring/dashboards | Dashboards overview
google_monitoring_dashboard | Dashboards in Cloud Monitoring let you visualize, correlate, and monitor telemetry data across your Google Cloud services…
> https://docs.cloud.google.com/monitoring/settings | Metrics scopes overview
google_monitoring_monitored_project
> https://docs.cloud.google.com/monitoring/uptime-checks/introduction | Synthetic monitoring overview
google_monitoring_uptime_check_config | Uptime checks let you periodically query public or private endpoints that respond to HTTP, HTTPS, or TCP requests…
> https://docs.cloud.google.com/resource-manager/docs/managing-notification-contacts | Essential Contacts overview
google_essential_contacts_contact | Essential Contacts provides contact information that other services can access to send their specific notifications.
> https://docs.cloud.google.com/resource-manager/docs/organization-policy/overview | Organization Policy overview
google_org_policy_policy | An organization policy configures a single constraint that restricts one or more Google Cloud services.
> https://docs.cloud.google.com/resource-manager/docs/tags/tags-overview | Tags overview
google_tags_tag_key google_tags_tag_value | Tags are key-value pairs that you can attach to your Google Cloud resources to annotate them.
> https://docs.cloud.google.com/access-context-manager/docs/overview | Access Context Manager Overview
google_access_context_manager_access_policy | An access policy is a container for all of your Access Context Manager resources…
google_access_context_manager_access_level | Access levels describe the requirements for requests to be honored.
> https://docs.cloud.google.com/vpc-service-controls/docs/service-perimeters | Service perimeter details and configuration
google_access_context_manager_service_perimeter
> https://docs.cloud.google.com/compute/docs/regions-zones | Regions and zones
google_compute_zones | A zone is a deployment area within a region.
> https://docs.cloud.google.com/storage/docs/projects | Projects
google_storage_project_service_account | A service agent is a special type of service account that acts on behalf of a Google Cloud service.
> https://kubernetes.io/docs/concepts/overview/working-with-objects/namespaces/ | Namespaces
kubernetes_namespace_v1 | In Kubernetes, namespaces provide a mechanism for isolating groups of resources within a single cluster.
> https://kubernetes.io/docs/concepts/workloads/controllers/deployment/ | Deployments
kubernetes_deployment_v1 | A Deployment manages a set of Pods to run an application workload, usually one that doesn't maintain state.
> https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/ | StatefulSets
kubernetes_stateful_set_v1 | A StatefulSet runs a group of Pods, and maintains a sticky identity for each of those Pods.
> https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/ | CronJob
kubernetes_cron_job_v1 | A CronJob starts one-time Jobs on a repeating schedule.
> https://kubernetes.io/docs/concepts/services-networking/service/ | Service
kubernetes_service_v1 | Expose an application running in your cluster behind a single outward-facing endpoint…
> https://kubernetes.io/docs/concepts/services-networking/ingress/ | Ingress
kubernetes_ingress_v1 | The Ingress concept lets you map traffic to different backends based on rules you define via the Kubernetes API.
> https://kubernetes.io/docs/concepts/configuration/configmap/ | ConfigMaps
kubernetes_config_map_v1 | A ConfigMap is an API object used to store non-confidential data in key-value pairs.
> https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/ | Horizontal Pod Autoscaling
kubernetes_horizontal_pod_autoscaler_v2 | Horizontal scaling means that the response to increased load is to deploy more Pods.
> https://kubernetes.io/docs/concepts/workloads/pods/disruptions/ | Disruptions
kubernetes_pod_disruption_budget_v1 | A PDB limits the number of Pods of a replicated application that are down simultaneously from voluntary disruptions.
> https://kubernetes.io/docs/concepts/services-networking/network-policies/ | Network Policies
kubernetes_network_policy_v1 | NetworkPolicies allow you to specify rules for traffic flow within your cluster, and also between Pods and the outside world…
> https://kubernetes.io/docs/concepts/policy/resource-quotas/ | Resource Quotas
kubernetes_resource_quota_v1 | A resource quota, defined by a ResourceQuota object, provides constraints that limit aggregate resource consumption per namespace.
> https://kubernetes.io/docs/concepts/policy/limit-range/ | Limit Ranges
kubernetes_limit_range_v1 | A LimitRange is a policy to constrain the resource allocations (limits and requests) that you can specify for each applicable object kind (such as Pod or PersistentVolumeClaim) in a namespace.
> https://kubernetes.io/docs/concepts/scheduling-eviction/pod-priority-preemption/ | Pod Priority and Preemption
kubernetes_priority_class_v1 | Priority indicates the importance of a Pod relative to other Pods.
> https://kubernetes.io/docs/concepts/security/service-accounts/ | Service Accounts
kubernetes_service_account_v1 | A service account is a type of non-human account that, in Kubernetes, provides a distinct identity in a Kubernetes cluster.
> https://kubernetes.io/docs/reference/access-authn-authz/rbac/ | Using RBAC Authorization
kubernetes_role_v1 | An RBAC Role or ClusterRole contains rules that represent a set of permissions.
kubernetes_role_binding_v1 | A role binding grants the permissions defined in a role to a user or set of users.
`;
