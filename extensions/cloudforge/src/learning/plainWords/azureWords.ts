/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// What each Azure block is, in everyday words. One line per block: type | name | what it is | part it plays.
// How to write one: see README.md in this folder.

export const AZURE_WORDS = `
azurerm_resource_group | Resource group | A folder in Azure that holds everything that belongs together. Delete the folder and everything in it goes too. | needed
azurerm_virtual_network | Virtual network | A private road system inside Azure. Things on it can reach each other without going over the internet. | needed
azurerm_subnet | Subnet | One section of a private network. Each part of the design gets its own section, so rules can differ per section. | needed
azurerm_virtual_network_peering | Network peering | A bridge between two private networks. Each direction is a block of its own, so one bridge needs two. | joins
azurerm_virtual_network_dns_servers | Network DNS setting | Tells a private network which phone book to use when it looks up names. | joins
azurerm_network_interface | Network interface | The network socket of a virtual machine. It gives the machine its private address. | needed
azurerm_network_security_group | Network security group | A guest list for a section of the network. It holds the rules for what may come in and go out. | protects
azurerm_network_security_rule | Security rule | One line on the guest list: who may connect, to what, or who is refused. | protects
azurerm_subnet_network_security_group_association | Security group link | Hangs a guest list on a subnet. Without this link the list has no effect there. | protects
azurerm_public_ip | Public IP address | A street address on the internet. Something else, such as a gateway, has to use it before anyone can visit. | needed
azurerm_nat_gateway | NAT gateway | The way out to the internet for private machines. They can call out, but nobody can call in through it. | needed
azurerm_nat_gateway_public_ip_association | NAT gateway address link | Gives the NAT gateway the public address it uses when machines call out. | joins
azurerm_subnet_nat_gateway_association | NAT gateway link | Sends the outgoing internet traffic of a subnet through the NAT gateway. | joins
azurerm_route_table | Route table | A set of road signs for a subnet. It says where traffic goes next. | needed
azurerm_route | Route | One road sign: traffic for this destination goes that way. | needed
azurerm_subnet_route_table_association | Route table link | Puts the road signs up in a subnet. Without this link they are not used. | joins
azurerm_application_gateway | Application Gateway | The front door for websites. It receives every visitor and sends them to the right site behind it. | needed
azurerm_web_application_firewall_policy | Web firewall rules | The rule book of the guard at the front door. It says which web requests look like an attack and are stopped. | protects
azurerm_firewall | Azure Firewall | A checkpoint that network traffic passes through. It lets through only what its rules allow. | protects
azurerm_firewall_policy | Firewall policy | The rule book of an Azure Firewall. | protects
azurerm_firewall_policy_rule_collection_group | Firewall rules | A chapter in the firewall's rule book, with the actual rules: what may pass and what may not. | protects
azurerm_ip_group | IP group | A named list of addresses, so firewall rules can say "the offices" instead of repeating every address. | needed
azurerm_bastion_host | Azure Bastion | A guarded side entrance for administrators. You reach a private machine through your browser, and the machine needs no public address. | needed | You can remove it if you have another way in, such as a VPN.
azurerm_network_ddos_protection_plan | DDoS protection plan | Extra protection against floods of fake traffic that try to knock a service over. It has a high fixed monthly price. | protects
azurerm_virtual_network_gateway | VPN gateway | The end of an encrypted tunnel, on the Azure side. Offices or people connect to it to reach the private network. | needed | You can remove it if nobody connects from outside Azure.
azurerm_local_network_gateway | Office side of the VPN | A note for Azure that describes the other end of the tunnel: the public address of your office and the networks behind it. | needed
azurerm_virtual_network_gateway_connection | VPN connection | The tunnel itself, between the VPN gateway and your office. | joins
azurerm_virtual_wan | Virtual WAN | One managed network that joins offices, networks and regions, so you do not build all the links yourself. | needed
azurerm_virtual_hub | Virtual hub | The meeting point of a Virtual WAN in one region. Networks and offices plug in here. | needed
azurerm_virtual_hub_connection | Hub connection | Plugs one private network into the virtual hub. | joins
azurerm_virtual_hub_routing_intent | Hub routing rule | Makes traffic through the hub pass the firewall first. | protects
azurerm_vpn_gateway | Hub VPN gateway | Where offices connect to a virtual hub over an encrypted tunnel. | needed
azurerm_vpn_site | VPN site | Describes one of your offices to Azure: its address and its network. | needed
azurerm_vpn_gateway_connection | Hub VPN connection | The tunnel between one office and the hub. | joins
azurerm_private_endpoint | Private endpoint | An inside door to a service. It gives the service a private address, so you reach it without the internet. | needed
azurerm_private_dns_zone | Private DNS zone | A private phone book. It turns the name of a service into its private address. | needed
azurerm_private_dns_zone_virtual_network_link | Phone book link | Lets one network use the private phone book. Without it, that network cannot look names up there. | joins
azurerm_private_dns_a_record | Private DNS record | One entry in the private phone book: this name has this address. | needed
azurerm_private_dns_resolver | DNS resolver | A telephone operator between Azure and your office. It answers name questions in both directions. | needed
azurerm_private_dns_resolver_inbound_endpoint | Resolver way in | The address your office asks when it wants to look up a private name in Azure. | needed
azurerm_private_dns_resolver_outbound_endpoint | Resolver way out | The point from which Azure asks your office about names it does not know. | needed
azurerm_private_dns_resolver_dns_forwarding_ruleset | Forwarding rule list | A list that says which names are asked elsewhere. | needed
azurerm_private_dns_resolver_forwarding_rule | Forwarding rule | One line on that list: questions about these names go to that server. | needed
azurerm_private_dns_resolver_virtual_network_link | Forwarding list link | Lets one network use the forwarding rules. | joins
azurerm_cdn_frontdoor_profile | Front Door | A front door that stands all over the world. Visitors enter near where they are and are sent on to your site. | needed
azurerm_cdn_frontdoor_endpoint | Front Door address | The web address that visitors use for Front Door. | needed
azurerm_cdn_frontdoor_origin_group | Origin group | A list of the places where your site really runs, with a check of which ones are healthy. | needed
azurerm_cdn_frontdoor_origin | Origin | One place where your site really runs. | needed
azurerm_cdn_frontdoor_route | Front Door route | Says which web addresses go to which group of places. | joins
azurerm_cdn_frontdoor_firewall_policy | Front Door firewall rules | The rule book of the guard at Front Door. It stops requests that look like an attack. | protects
azurerm_cdn_frontdoor_security_policy | Firewall link | Puts the guard at the door. Without this link the firewall rules are not used. | protects
azurerm_linux_virtual_machine | Linux virtual machine | A computer you rent in Azure, running Linux. You look after what runs on it. | needed
azurerm_windows_virtual_machine | Windows virtual machine | A computer you rent in Azure, running Windows. You look after what runs on it. | needed
azurerm_linux_virtual_machine_scale_set | Virtual machine scale set | A group of identical computers. Azure can add or remove some as it gets busier or quieter. | needed
azurerm_dev_test_global_vm_shutdown_schedule | Shutdown timer | Switches a virtual machine off at a set time each day, to save money. | extra
azurerm_monitor_autoscale_setting | Autoscale rule | Says when to add computers and when to take some away. | extra | The number of computers then stays the same, however busy it gets.
azurerm_service_plan | App Service plan | The computers that your web apps run on. You pay for the plan, not for each app on it. | needed
azurerm_linux_web_app | Web app | Your website or API. Azure looks after the computer; you bring the code. It starts empty. | needed
azurerm_function_app_flex_consumption | Function app | Small pieces of code that run when something happens, such as a message or a set time. | needed
azurerm_container_registry | Container registry | A storeroom for your packed applications (container images). Other services fetch them from here. | needed
azurerm_container_app_environment | Container Apps environment | The shared home of a group of container apps. Apps in it can reach each other. | needed
azurerm_container_app | Container app | Your application, packed as a container and run by Azure. It can grow and shrink with traffic. | needed
azurerm_kubernetes_cluster | Kubernetes cluster (AKS) | A system that runs many containers over several computers, restarts them when they fail and spreads the load. | needed
azurerm_kubernetes_cluster_node_pool | Node pool | An extra group of computers for the cluster, for example only for your applications. | needed
azurerm_storage_account | Storage account | A place for files and data in Azure. The parts below it hold the actual files. | needed
azurerm_storage_container | Storage container | A folder in a storage account. | needed
azurerm_storage_account_static_website | Static website setting | Lets a storage account show its files as a website. | needed
azurerm_storage_management_policy | Storage clean-up rule | Moves old files to cheaper storage or deletes them after some time. | extra | Old files then stay and keep costing money.
azurerm_mssql_server | SQL server | The entrance to one or more SQL databases. It keeps sign-in and network settings. | needed
azurerm_mssql_database | SQL database | The database itself: tables with the data of your application. | needed
azurerm_mssql_failover_group | SQL failover group | Keeps a copy of the database in another region and one address that always points to the working one. | protects
azurerm_postgresql_flexible_server | PostgreSQL server | A PostgreSQL database server that Azure looks after. | needed
azurerm_postgresql_flexible_server_database | PostgreSQL database | One database on that server, with the data of your application. | needed
azurerm_postgresql_flexible_server_active_directory_administrator | Database administrator | Says which person or group may manage the database server, with their normal Microsoft sign-in. | access
azurerm_cosmosdb_account | Cosmos DB account | A database service for data in documents. It can keep copies in several regions. | needed
azurerm_cosmosdb_sql_database | Cosmos DB database | One database in the Cosmos DB account. | needed
azurerm_cosmosdb_sql_container | Cosmos DB container | Where the documents are kept, a bit like a table. | needed
azurerm_cosmosdb_sql_role_assignment | Cosmos DB access | Lets an application read or write the data in Cosmos DB, without a password. | access
azurerm_servicebus_namespace | Service Bus | A post office for applications. One leaves a message, another picks it up when it is ready. | needed
azurerm_servicebus_queue | Queue | A post box. Each message is handled by one receiver. | needed
azurerm_servicebus_topic | Topic | A notice board. Every subscription gets its own copy of each message. | needed
azurerm_servicebus_subscription | Subscription to a topic | One reader's own copy of the messages on a topic. | needed
azurerm_key_vault | Key Vault | A safe for passwords, keys and certificates. It also records who opened it. | needed
azurerm_key_vault_certificate | Certificate | Proof that a website is who it says it is. Browsers need it to show the padlock. | needed
azurerm_user_assigned_identity | Managed identity | A staff badge for an application. It shows the badge to other services instead of a password. | needed
azurerm_role_assignment | Access grant | Lets a person or application do a certain job on something: who, what, and where. | access
azurerm_role_definition | Custom role | A job description of your own: exactly which actions the role allows. | needed
azurerm_management_lock | Delete lock | Stops anyone from deleting something by accident. | protects
azurerm_log_analytics_workspace | Log workspace | The logbook. Other blocks write down what happens, and you search it here. | watches | Blocks that write to it must be changed first.
azurerm_log_analytics_data_export_rule | Log export | Copies new log entries to another place, for example to keep them longer. | watches
azurerm_log_analytics_saved_search | Saved search | A question about the logs, saved so that you do not have to write it again. | extra
azurerm_application_insights | Application Insights | A health monitor for your application: how fast it is, what fails and why. | watches | Apps that send data to it must be changed first.
azurerm_application_insights_workbook | Workbook | A page with charts made from the logs. | watches
azurerm_monitor_diagnostic_setting | Log switch | Makes a block write its activity to the logbook. Azure keeps little by itself. | watches
azurerm_monitor_action_group | Alert contacts | The list of who is told when an alert goes off, and how. | watches | Alerts that use it must go too.
azurerm_monitor_metric_alert | Number alert | Warns you when a number goes too high or too low, such as failed requests. | watches
azurerm_monitor_activity_log_alert | Change alert | Warns you when somebody changes a certain thing in Azure. | watches
azurerm_monitor_scheduled_query_rules_alert_v2 | Log alert | Searches the logs every few minutes and warns you when it finds something. | watches
azurerm_monitor_data_collection_endpoint | Log collection address | The address that machines send their logs to. | watches
azurerm_monitor_data_collection_rule | Log collection rule | Says which logs to collect and where to put them. | watches
azurerm_consumption_budget_resource_group | Budget for a resource group | Sends a warning when spending in a resource group reaches an amount. It does not stop the spending. | watches
azurerm_consumption_budget_subscription | Budget for a subscription | Sends a warning when spending in the whole subscription reaches an amount. It does not stop the spending. | watches
azurerm_consumption_budget_management_group | Budget for a management group | Sends a warning when spending over several subscriptions reaches an amount. It does not stop the spending. | watches
azurerm_policy_definition | Policy rule | A house rule that Azure checks, such as "no public addresses". It does nothing until it is assigned. | protects
azurerm_resource_group_policy_assignment | Policy on a resource group | Applies a house rule to one resource group. Depending on its setting it only reports what breaks the rule, or refuses it. | protects | Your services keep running. You only lose the check.
azurerm_subscription_policy_assignment | Policy on a subscription | Applies a house rule to a whole subscription. | protects | Your services keep running. You only lose the check.
azurerm_management_group_policy_assignment | Policy on a management group | Applies a house rule to all subscriptions in a management group. | protects | Your services keep running. You only lose the check.
azurerm_management_group_policy_set_definition | Set of policies | Several house rules in one bundle, so they are assigned together. | protects
azurerm_management_group_policy_remediation | Policy repair | Fixes things that already existed before the house rule came. | protects
azurerm_subscription_policy_remediation | Policy repair | Fixes things that already existed before the house rule came. | protects
azurerm_management_group | Management group | A folder for subscriptions. Rules and access set here count for everything below it. | needed
azurerm_management_group_subscription_association | Subscription placement | Puts a subscription in a management group. | joins
azurerm_recovery_services_vault | Backup vault | The place where backups of your machines are kept, away from the machines themselves. | protects
azurerm_backup_policy_vm | Backup schedule | Says how often a machine is backed up and how long the backups are kept. | protects
azurerm_backup_protected_vm | Backup of a machine | Switches backup on for one machine, with the chosen schedule. | protects
azurerm_security_center_contact | Security contact | Who Microsoft writes to when it sees a security problem. | watches
azurerm_security_center_subscription_pricing | Defender plan | Switches on Microsoft Defender, which looks for threats, for one kind of service. It is charged for. | protects
azurerm_sentinel_log_analytics_workspace_onboarding | Microsoft Sentinel | Turns a log workspace into a security desk that looks for attacks. | watches
azurerm_sentinel_alert_rule_fusion | Combined attack detection | Joins small signs from different places that together look like one attack. | watches
azurerm_sentinel_alert_rule_ms_security_incident | Microsoft alerts rule | Opens a case in Sentinel for alerts from other Microsoft security products. | watches
azurerm_sentinel_alert_rule_scheduled | Detection rule | Searches the logs at set times for one kind of suspicious behaviour. | watches
azurerm_sentinel_automation_rule | Case handling rule | Does something by itself when a case opens, such as giving it a label. | watches
azurerm_sentinel_data_connector_azure_active_directory | Sign-in feed | Brings Microsoft's sign-in warnings into Sentinel. | watches
azurerm_sentinel_data_connector_azure_security_center | Defender feed | Brings the warnings of Defender for Cloud into Sentinel. | watches
azurerm_sentinel_data_connector_microsoft_threat_intelligence | Threat feed | Brings in Microsoft's list of known bad addresses and files. | watches
azurerm_sentinel_watchlist | Watchlist | A list you keep for the detection rules, such as important accounts. | watches
azurerm_sentinel_watchlist_item | Watchlist entry | One line on a watchlist. | watches
azurerm_client_config | Your own sign-in | Looks up which Azure account and tenant you are working in. | lookup
azurerm_subscription | Subscription | Looks up details of the Azure subscription. | lookup
azuread_client_config | Your own sign-in | Looks up who is signed in to Microsoft Entra ID. | lookup
azuread_application | App registration | Registers an application with Microsoft Entra ID, so that people or programs can sign in to it. | needed
azuread_service_principal | Service principal | The account of an application in your organisation. Access is given to this account. | needed
azuread_application_federated_identity_credential | Sign-in without a password | Lets a pipeline elsewhere, such as GitHub, sign in as the application without a stored password. | access
azuread_app_role_assignment | App permission | Gives one application permission to use another. | access
azuread_group | Group of people | A group in Microsoft Entra ID. You give access to the group once, not to each person. | needed
azuread_group_member | Group member | Puts one person or application in a group. | access
`;
