/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// What each AWS block is, in everyday words. One line per block: type | name | what it is | part it plays.
// How to write one: see README.md in this folder.

export const AWS_WORDS = `
aws_vpc | Private network (VPC) | Your own private road system inside AWS. Things on it can reach each other without the internet. | needed
aws_subnet | Subnet | One section of the private network, in one data centre zone. | needed
aws_internet_gateway | Internet gateway | The gate between your private network and the internet. Without it nothing can come in or go out that way. | needed
aws_nat_gateway | NAT gateway | The way out to the internet for private machines. They can call out, but nobody can call in through it. | needed
aws_eip | Fixed public address | A street address on the internet that stays the same. | needed
aws_route_table | Route table | A set of road signs for subnets. It says where traffic goes next. | needed
aws_default_route_table | Main route table | The road signs that a subnet gets when nobody gave it any. | needed
aws_route | Route | One road sign: traffic for this destination goes that way. | needed
aws_route_table_association | Route table link | Puts the road signs up in one subnet. | joins
aws_security_group | Security group | A guest list around a machine or service. It holds the rules for what may come in and go out. | protects | Blocks that use it must be changed first.
aws_vpc_security_group_ingress_rule | Way in rule | One line on the guest list: who may connect, and to which door (port). | needed
aws_vpc_security_group_egress_rule | Way out rule | One line on the guest list: where this machine or service may connect to. | needed
aws_vpc_endpoint | Private door to AWS | A way to reach an AWS service from the private network without going over the internet. | needed
aws_flow_log | Traffic log | Writes down who talked to whom on the network. | watches
aws_ec2_managed_prefix_list | Address list | A named list of addresses, so that rules can use the name instead of repeating them. | needed
aws_ec2_transit_gateway | Transit gateway | A roundabout that joins many private networks, so you do not link each pair. | needed
aws_ec2_transit_gateway_vpc_attachment | Roundabout exit | Connects one private network to the transit gateway. | joins
aws_ec2_transit_gateway_vpc_attachment_accepter | Accepting a connection | Says yes to a network from another account that wants to join the transit gateway. | joins
aws_ec2_transit_gateway_route_table | Roundabout signs | Says which networks may reach each other through the transit gateway. | needed
aws_ec2_transit_gateway_route | Roundabout sign | One line: traffic for this destination takes that exit. | needed
aws_ec2_transit_gateway_route_table_association | Signs for a connection | Says which set of signs a connected network follows. | joins
aws_ec2_transit_gateway_route_table_propagation | Automatic signs | Adds the addresses of a connected network to the signs by itself. | joins
aws_networkfirewall_firewall | Network Firewall | A checkpoint that network traffic passes through. It lets through only what its rules allow. | protects
aws_networkfirewall_firewall_policy | Firewall policy | The rule book of the Network Firewall. | protects
aws_networkfirewall_rule_group | Firewall rules | A chapter in the rule book, with the actual rules. | protects
aws_networkfirewall_logging_configuration | Firewall log | Writes down what the firewall allowed and stopped. | watches
aws_lb | Load balancer | A receptionist. It takes every request and hands it to a machine that is healthy and free. | needed
aws_lb_listener | Listener | The door the load balancer listens at, and what it does with a request. | needed
aws_lb_target_group | Target group | The list of machines or containers that answer requests, with a health check. | needed
aws_wafv2_web_acl | Web firewall rules | The rule book of a guard in front of your site. It stops requests that look like an attack. | protects
aws_wafv2_web_acl_association | Web firewall link | Puts the guard at the door. Without this link the rules are not used. | protects
aws_cloudfront_distribution | CloudFront | Copies of your site close to visitors all over the world, so pages open fast. | needed
aws_cloudfront_origin_access_control | CloudFront key | Lets only CloudFront read the files, so the storage itself can stay closed. | protects | CloudFront can then no longer read a closed bucket.
aws_cloudfront_response_headers_policy | Browser safety settings | Adds instructions for browsers that make some attacks harder. | protects
aws_route53_zone | DNS zone | The phone book for your domain name. | needed
aws_route53_record | DNS record | One entry in that phone book: this name goes to that address. | needed
aws_route53_health_check | Health check | Tests from outside whether your site answers. | watches
aws_route53_resolver_endpoint | DNS resolver | A telephone operator between AWS and your office for private names. | needed
aws_instance | Virtual machine (EC2) | A computer you rent in AWS. You look after what runs on it. | needed
aws_launch_template | Launch template | The recipe for a new machine: its size, its system and its settings. | needed
aws_autoscaling_group | Auto Scaling group | A group of identical machines. It replaces broken ones and can grow or shrink. | needed
aws_autoscaling_policy | Scaling rule | Says when to add machines and when to take some away. | extra | The number of machines then stays the same, however busy it gets.
aws_iam_instance_profile | Badge holder | Hands a staff badge (role) to a virtual machine. | joins
aws_ecs_cluster | ECS cluster | The place where your containers run. | needed
aws_ecs_task_definition | Container recipe | Says which container to run, with how much memory and which settings. | needed
aws_ecs_service | Container service | Keeps the wanted number of containers running and replaces the ones that stop. | needed
aws_appautoscaling_target | Scaling limits | Says how few and how many copies there may be. | extra | The number of copies then stays the same, however busy it gets.
aws_appautoscaling_policy | Scaling rule | Says when to add copies and when to take some away. | extra | The number of copies then stays the same, however busy it gets.
aws_ecr_repository | Container registry | A storeroom for your packed applications (container images). | needed
aws_ecr_repository_policy | Registry access rule | Says who may fetch or store images. | access
aws_ecr_lifecycle_policy | Registry clean-up rule | Deletes old images, so that they do not keep costing money. | extra
aws_eks_cluster | Kubernetes cluster (EKS) | A system that runs many containers over several machines, restarts them when they fail and spreads the load. | needed
aws_eks_node_group | Node group | The machines on which the cluster runs your containers. | needed
aws_eks_addon | Cluster add-on | An extra part for the cluster that AWS keeps up to date, such as its network or name lookup. | needed
aws_lambda_function | Lambda function | A small piece of code that runs when something happens. You pay when it runs. | needed
aws_lambda_alias | Function alias | A fixed name that points to one version of the code, so you can switch versions safely. | needed
aws_lambda_permission | Permission to call | Lets another service, such as an API, start the function. | access
aws_lambda_event_source_mapping | Message link | Feeds messages from a queue or stream to the function. | joins
aws_apigatewayv2_api | API Gateway | The reception desk for an API. It takes web requests and passes them on. | needed
aws_apigatewayv2_route | API route | Says which address and action of the API goes where. | joins
aws_apigatewayv2_integration | API link | Connects the API to the code that gives the answer. | joins
aws_apigatewayv2_stage | API stage | A published version of the API, which people can call. | needed
aws_apigatewayv2_authorizer | API sign-in check | Checks the sign-in of a caller before the request goes on. | protects
aws_cognito_user_pool | User list | Keeps the accounts of your users and lets them sign in. | needed
aws_cognito_user_pool_client | App sign-in settings | Lets one application use the user list for signing in. | needed
aws_s3_bucket | S3 bucket | A storage box for files. | needed
aws_s3_bucket_policy | Bucket access rules | Says who may do what with the files, for example only over HTTPS. | protects | Services that get their access from it can then no longer use the bucket.
aws_s3_bucket_public_access_block | Public access lock | Makes sure the files cannot be opened to the whole internet by mistake. | protects
aws_s3_bucket_ownership_controls | File ownership rule | Makes you the owner of every file in the bucket, whoever put it there. | protects
aws_s3_bucket_versioning | File history | Keeps older versions of files, so a mistake can be undone. | protects
aws_s3_bucket_server_side_encryption_configuration | Bucket encryption | Scrambles the files on disk with a chosen key. AWS always encrypts; this says which key is used. | protects
aws_s3_bucket_lifecycle_configuration | File clean-up rule | Moves old files to cheaper storage or deletes them after some time. | extra | Old files then stay and keep costing money.
aws_s3_bucket_replication_configuration | Copy to another bucket | Copies new files to a bucket somewhere else, in case one region fails. | protects
aws_dynamodb_table | DynamoDB table | A fast database table that grows by itself. | needed
aws_db_instance | Database (RDS) | A database server that AWS looks after: updates, backups and replacement. | needed
aws_db_subnet_group | Database placement | Says in which subnets the database may stand. | joins
aws_rds_cluster | Aurora database cluster | A database that keeps its data in several places at once. | needed
aws_rds_cluster_instance | Aurora database machine | A machine that does the work for the database cluster. | needed
aws_rds_global_cluster | Database over regions | Joins database clusters in different regions, so that one can take over. | needed
aws_sqs_queue | Queue | A post box between two applications. Messages wait here until they are handled. | needed
aws_sqs_queue_policy | Queue access rule | Says who may put messages in the queue or take them out. | access
aws_sqs_queue_redrive_allow_policy | Failed message rule | Says which queues may send their failed messages here. | protects
aws_sns_topic | Topic | A notice board. Everyone who subscribed gets a copy of each message. | needed
aws_sns_topic_subscription | Topic subscription | One receiver on the list, such as a queue or an email address. | joins
aws_sns_topic_policy | Topic access rule | Says who may post on the notice board. | access
aws_cloudwatch_event_bus | Event bus | A channel on which services announce that something happened. | needed
aws_cloudwatch_event_rule | Event rule | Watches for certain announcements, or a set time, and then starts something. | needed
aws_cloudwatch_event_target | Event target | What is started when the event rule matches. | joins
aws_cloudwatch_log_group | Logbook | Where a service writes down what it did, for as long as you choose. | watches | Many services then make one of their own, which is kept for ever.
aws_cloudwatch_metric_alarm | Alarm | Warns you when a number goes too high or too low, such as errors. | watches
aws_cloudwatch_dashboard | Dashboard | A page with charts of how things are doing. | watches
aws_cloudtrail | CloudTrail | Writes down who did what in the AWS account. | watches
aws_kms_key | Encryption key | A key that scrambles data. Without the key nobody can read it, not even with the files in hand. | protects | Never delete a key that is in use. Everything locked with it is lost.
aws_kms_alias | Key name | A readable name for an encryption key. | extra
aws_kms_key_policy | Key access rule | Says who may use the encryption key and who may manage it. | access
aws_secretsmanager_secret | Secret | A safe for one password or key. | needed
aws_ssm_parameter | Setting | A value kept in one place that applications look up, such as an address or a password. | needed
aws_iam_role | Role | A staff badge for a service or a person. It says who may wear it; the policies on it say what it opens. | access
aws_iam_role_policy | Role permissions | What the badge opens, written on this one role. | access
aws_iam_policy | Permission list | A list of allowed actions that you can put on several roles. | access
aws_iam_role_policy_attachment | Permission link | Puts a permission list on a role. | access
aws_iam_policy_document | Permission text | Writes the text of a permission list. It makes nothing in AWS. | lookup
aws_iam_openid_connect_provider | Trust in another sign-in | Lets AWS accept sign-ins from elsewhere, such as GitHub, so no password has to be stored. | access
aws_accessanalyzer_analyzer | Access check | Looks for things that people outside your account can reach. | watches
aws_guardduty_detector | GuardDuty | Looks for signs of a break-in in the account. | watches
aws_guardduty_organization_admin_account | GuardDuty manager | Says which account looks after GuardDuty for the whole company. | watches
aws_guardduty_organization_configuration | GuardDuty for new accounts | Switches GuardDuty on by itself in new accounts. | watches
aws_securityhub_organization_admin_account | Security Hub manager | Says which account looks after security findings for the whole company. | watches
aws_securityhub_organization_configuration | Security Hub for new accounts | Switches Security Hub on by itself in new accounts. | watches
aws_config_configuration_aggregator | Settings overview | Brings the settings of all accounts together in one place. | watches
aws_organizations_organization | Organisation | The company as a whole in AWS, with all its accounts. | needed
aws_organizations_organizational_unit | Department | A folder for accounts. Rules set here count for every account in it. | needed
aws_organizations_policy | Company rule | A limit that nobody in an account can go past, whatever access they have. | protects
aws_organizations_policy_attachment | Company rule link | Applies a company rule to a department or account. | protects
aws_backup_vault | Backup vault | The place where backups are kept. | protects
aws_backup_vault_policy | Backup access rule | Says who may touch the backups. | protects
aws_backup_vault_lock_configuration | Backup lock | Stops anyone from deleting backups too early, also an administrator. | protects
aws_backup_global_settings | Backup over accounts | Allows backups to be copied between the accounts of the company. | protects
aws_ram_resource_share | Shared item | Shares something, such as a network, with other accounts. | needed
aws_ram_resource_association | What is shared | Says which thing is in the share. | joins
aws_ram_principal_association | Who it is shared with | Says which account or department may use the share. | joins
aws_glue_catalog_database | Data catalogue | A list of which data you have and how it is laid out. | needed
aws_glue_crawler | Data crawler | Looks through files and adds what it finds to the data catalogue. | needed
aws_glue_security_configuration | Crawler encryption | Says how the crawler scrambles what it writes. | protects
aws_athena_workgroup | Athena workgroup | Settings for asking questions about files with SQL, such as a limit on how much is read. | needed
aws_vpclattice_service_network | Service network | A meeting place where services in different networks and accounts find each other. | needed
aws_vpclattice_service | Lattice service | One application that others can call through the service network. | needed
aws_vpclattice_listener | Lattice listener | The door at which that application takes calls. | needed
aws_vpclattice_listener_rule | Lattice rule | Says which calls go to which group of machines. | needed
aws_vpclattice_target_group | Lattice target group | The machines or functions that answer the calls. | needed
aws_vpclattice_target_group_attachment | Lattice target | Puts one machine or function in that group. | joins
aws_vpclattice_service_network_service_association | Service link | Makes an application known in the service network. | joins
aws_vpclattice_service_network_vpc_association | Network link | Lets a private network use the service network. | joins
aws_vpclattice_auth_policy | Lattice access rule | Says who may call the application. | access
aws_vpclattice_access_log_subscription | Lattice log | Writes down the calls that are made. | watches
aws_availability_zones | Data centre zones | Looks up which data centre zones the region has. | lookup
aws_caller_identity | Your own account | Looks up which AWS account you are signed in to. | lookup
aws_partition | AWS version | Looks up whether this is normal AWS or a special one, such as the one for China. | lookup
archive_file | ZIP file | Packs your code into a ZIP file on your own computer, ready to upload. | lookup
`;
