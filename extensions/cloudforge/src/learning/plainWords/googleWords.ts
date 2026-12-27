/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// What each Google Cloud and Kubernetes block is, in everyday words. One line per block: type | name | what it is | part it plays.
// How to write one: see README.md in this folder.

export const GOOGLE_WORDS = `
google_project | Project | A folder in Google Cloud that holds everything that belongs together, with its own bill. | needed
google_project_service | Service switch | Switches a Google service on for the project. Nothing of that service can be made before that. | needed
google_folder | Folder | A folder for projects. Rules and access set here count for everything in it. | needed
google_compute_network | Private network (VPC) | Your own private road system inside Google Cloud. It spans all regions. | needed
google_compute_subnetwork | Subnet | One section of the private network, in one region. | needed
google_compute_subnetwork_iam_member | Subnet access | Lets a person or application use a subnet. | access
google_compute_firewall | Firewall rule | One line on the guest list of the network: who may connect, or who is refused. | protects | If the rule lets something in that you need, that stops working.
google_compute_firewall_policy | Firewall rule book | A set of firewall rules for a whole company or folder. | protects
google_compute_firewall_policy_rule | Firewall rule | One rule in that rule book. | protects
google_compute_firewall_policy_association | Rule book link | Applies the rule book to a folder or the company. | protects
google_compute_network_firewall_policy | Network rule book | A set of firewall rules for one or more networks. | protects
google_compute_network_firewall_policy_rule | Network rule | One rule in that rule book. | protects
google_compute_network_firewall_policy_association | Network rule book link | Applies the rule book to a network. | protects
google_compute_route | Route | One road sign: traffic for this destination goes that way. | needed
google_compute_router | Cloud Router | Works out routes for the network. Cloud NAT and VPN need one. | needed
google_compute_router_nat | Cloud NAT | The way out to the internet for private machines. They can call out, but nobody can call in through it. | needed
google_compute_router_interface | Router socket | The place on the router where a VPN tunnel plugs in. | joins
google_compute_router_peer | Router neighbour | The router at the other end, with which routes are exchanged. | joins
google_compute_ha_vpn_gateway | VPN gateway | The end of an encrypted tunnel, on the Google side. | needed
google_compute_external_vpn_gateway | Office side of the VPN | Describes the VPN device at your office to Google. | needed
google_compute_vpn_tunnel | VPN tunnel | The encrypted tunnel itself. | joins
google_compute_address | Fixed address | An address that stays the same, in one region. | needed
google_compute_global_address | Fixed worldwide address | An address that stays the same and works all over the world, or a private range that is kept free for Google services. | needed
google_compute_shared_vpc_host_project | Shared network owner | Makes one project the owner of a network that other projects may use. | needed
google_compute_shared_vpc_service_project | Shared network user | Lets a project use the shared network. | joins
google_service_networking_connection | Private link to Google services | Joins your network to the one where Google runs services such as databases, so no internet is needed. | joins
google_network_connectivity_hub | Connectivity hub | A roundabout that joins networks and offices. | needed
google_network_connectivity_spoke | Connectivity spoke | Connects one network or tunnel to the roundabout. | joins
google_compute_forwarding_rule | Way in | Sends traffic for an address to the load balancer, in one region. | needed
google_compute_global_forwarding_rule | Way in, worldwide | Sends traffic for a worldwide address to the load balancer. | needed
google_compute_target_http_proxy | HTTP desk | Takes plain web requests. Here it is often used only to send visitors on to HTTPS. | needed
google_compute_target_https_proxy | HTTPS desk | Takes secure web requests, using the certificate. | needed
google_compute_region_target_https_proxy | HTTPS desk, one region | Takes secure web requests in one region, using the certificate. | needed
google_compute_url_map | Address map | Says which web address goes to which service. | needed
google_compute_region_url_map | Address map, one region | Says which web address goes to which service, in one region. | needed
google_compute_backend_service | Backend service | The group that answers requests, with its health check. | needed
google_compute_region_backend_service | Backend service, one region | The group that answers requests in one region, with its health check. | needed
google_compute_backend_bucket | Backend bucket | Lets the load balancer show files straight from storage. | needed
google_compute_region_network_endpoint_group | Endpoint group | Lets the load balancer send requests to a service such as Cloud Run. | joins
google_compute_managed_ssl_certificate | Certificate | Proof that your site is who it says it is. Google gets it and renews it. | needed
google_compute_ssl_policy | Encryption level | Says which old, weak kinds of encryption are refused. | protects
google_compute_security_policy | Web firewall rules (Cloud Armor) | The rule book of a guard in front of your site. It stops requests that look like an attack. | protects
google_compute_health_check | Health check | Tests whether machines still answer, so broken ones get no visitors. | needed
google_compute_region_health_check | Health check, one region | Tests whether machines in one region still answer. | needed
google_compute_instance | Virtual machine | A computer you rent in Google Cloud. You look after what runs on it. | needed
google_compute_instance_template | Machine recipe | The recipe for a new machine: its size, its system and its settings. | needed
google_compute_region_instance_group_manager | Machine group | A group of identical machines over several zones. It replaces broken ones. | needed
google_compute_region_autoscaler | Autoscale rule | Says when to add machines and when to take some away. | extra | The number of machines then stays the same, however busy it gets.
google_cloud_run_v2_service | Cloud Run service | Your application, packed as a container and run by Google. It can go down to zero when nobody visits. | needed
google_cloud_run_v2_service_iam_member | Permission to call | Says who may call the application. | access
google_container_cluster | Kubernetes cluster (GKE) | A system that runs many containers over several machines, restarts them when they fail and spreads the load. | needed
google_container_node_pool | Node pool | The machines on which the cluster runs your containers. | needed
google_artifact_registry_repository | Container registry | A storeroom for your packed applications (container images). | needed
google_artifact_registry_repository_iam_member | Registry access | Says who may fetch or store images. | access
google_storage_bucket | Storage bucket | A storage box for files. | needed
google_storage_bucket_object | File in storage | One file that is put in the storage box. | needed
google_storage_bucket_iam_member | Storage access | Lets a person or application read or write the files. | access
google_sql_database_instance | Database server (Cloud SQL) | A database server that Google looks after. | needed
google_sql_database | Database | One database on that server, with the data of your application. | needed
google_sql_user | Database user | An account to sign in to the database. | access
google_redis_instance | Redis cache | A fast short-term memory. Applications keep answers here that they need often. | needed
google_bigquery_dataset | BigQuery dataset | A folder of tables for questions about large amounts of data. | needed
google_bigquery_table | BigQuery table | One table with data. | needed
google_bigquery_dataset_iam_member | Dataset access | Lets a person or application read or write the tables. | access
google_pubsub_topic | Topic | A notice board for applications. Each subscription gets every message. | needed
google_pubsub_subscription | Subscription | One reader's own copy of the messages on a topic. | needed
google_pubsub_topic_iam_member | Topic access | Lets a person or application post messages. | access
google_pubsub_subscription_iam_member | Subscription access | Lets a person or application read messages. | access
google_secret_manager_secret | Secret | A safe for one password or key. The value itself is kept in a version. | needed
google_secret_manager_secret_version | Secret value | The value that is in the safe now. | needed
google_secret_manager_secret_iam_member | Secret access | Lets a person or application read the secret. | access
google_kms_key_ring | Key ring | A holder for encryption keys. It can never be deleted, only left empty. | protects
google_kms_crypto_key | Encryption key | A key that scrambles data. Without the key nobody can read it. | protects | Never destroy a key that is in use. Everything locked with it is lost.
google_kms_crypto_key_iam_member | Key access | Lets a person or service use the encryption key. | access
google_service_account | Service account | A staff badge for an application. It shows the badge to other services instead of a password. | needed
google_project_iam_member | Project access | Lets a person or application do a certain job in the project. | access
google_organization_iam_member | Company access | Lets a person or application do a certain job in the whole company. | access
google_organization_iam_audit_config | Record of reading data | Makes Google also write down who read data, not only who changed something. | watches
google_dns_managed_zone | DNS zone | A phone book for names. It can be public or only for your own network. | needed
google_dns_record_set | DNS record | One entry in that phone book: this name goes to that address. | needed
google_dns_policy | DNS settings of a network | Says how a network looks names up, and whether the questions are written down. | needed
google_logging_project_bucket_config | Log storage | The logbook, and how long it is kept. | watches
google_logging_project_sink | Log copy, one project | Sends chosen log entries of a project to another place. | watches
google_logging_folder_sink | Log copy, one folder | Sends chosen log entries of all projects in a folder to another place. | watches
google_logging_organization_sink | Log copy, whole company | Sends chosen log entries of the whole company to another place. | watches
google_logging_log_view | Log view | A window on part of the logs, so people see only what they need. | watches
google_logging_log_view_iam_member | Log view access | Says who may look through that window. | access
google_logging_linked_dataset | Logs as tables | Lets you ask questions about the logs with SQL. | watches
google_logging_metric | Counter from the logs | Counts how often something appears in the logs, so that an alert can use the number. | watches
google_logging_project_cmek_settings | Log encryption details | Looks up which account Google uses to lock the logs with your own key. | lookup
google_monitoring_alert_policy | Alert | Warns you when something goes wrong or a number goes too high. | watches
google_monitoring_notification_channel | Alert contact | Where a warning goes, such as an email address. | watches | Alerts that use it must be changed first.
google_monitoring_dashboard | Dashboard | A page with charts of how things are doing. | watches
google_monitoring_monitored_project | Extra project to watch | Lets one place also see the numbers of another project. | watches
google_monitoring_uptime_check_config | Uptime check | Visits your site from outside every few minutes to see whether it answers. | watches
google_essential_contacts_contact | Contact for Google | Who Google writes to about security, bills or outages. | watches
google_org_policy_policy | Company rule | A limit that Google enforces, such as "no public addresses". | protects
google_tags_tag_key | Label | The name of a label that rules can use, such as "environment". | needed
google_tags_tag_value | Label value | One value for that label, such as "production". | needed
google_access_context_manager_access_policy | Access policy | The holder for the rules below about who may come from where. | protects
google_access_context_manager_access_level | Access level | A condition for getting in, such as "from the office network". | protects
google_access_context_manager_service_perimeter | Service perimeter | A fence around projects. Data cannot be copied out past it, even by someone with access. | protects
google_compute_zones | Data centre zones | Looks up which zones the region has. | lookup
google_storage_project_service_account | Storage's own account | Looks up which account Google Storage uses, so it can be given access to a key. | lookup
`;

export const KUBERNETES_WORDS = `
kubernetes_namespace_v1 | Namespace | A room of its own in the cluster for one application or team. | needed
kubernetes_deployment_v1 | Deployment | Keeps the wanted number of copies of your application running, and updates them one by one. | needed
kubernetes_stateful_set_v1 | StatefulSet | Like a deployment, for applications that keep data. Each copy keeps its own name and its own disk. | needed
kubernetes_cron_job_v1 | Scheduled job | Runs a task at set times, such as every night. | needed
kubernetes_service_v1 | Service | One fixed address inside the cluster for all copies of an application. | needed
kubernetes_ingress_v1 | Ingress | Says which web address goes to which service. The cluster needs an ingress controller to act on it. | needed
kubernetes_config_map_v1 | Settings | Settings for an application that are not secret. | needed
kubernetes_horizontal_pod_autoscaler_v2 | Autoscale rule | Adds copies when it is busy and takes some away when it is quiet. | extra | The number of copies then stays the same, however busy it gets.
kubernetes_pod_disruption_budget_v1 | Maintenance rule | Keeps enough copies running while machines are updated. | protects
kubernetes_network_policy_v1 | Network rule | Says which applications in the cluster may talk to each other. It works only if the cluster's network supports it. | protects
kubernetes_resource_quota_v1 | Limit for a room | The most that everything in a namespace may use together. | protects
kubernetes_limit_range_v1 | Limit for one container | The standard and the most that one container may use. | protects
kubernetes_priority_class_v1 | Priority | Says which applications go first when there is not enough room. | extra
kubernetes_service_account_v1 | Service account | A staff badge for an application in the cluster. | needed
kubernetes_role_v1 | Role | A list of allowed actions in one namespace. | access
kubernetes_role_binding_v1 | Role link | Gives that list of actions to a person, a group or an application. | access
`;
