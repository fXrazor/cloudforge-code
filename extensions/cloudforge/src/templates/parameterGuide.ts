/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Fallback guidance for create-from-template parameters. A template author's own text in
// parameters.schema.json (description, x-cloudforge-help, examples, x-cloudforge-why-required)
// always wins; this fills the gaps for common variable names so every field in the wizard says
// what it is for and where to find the value, even for templates that do not say. Zero vscode
// imports; tested directly in Node.

export interface ParameterGuide {
	/** What the value is for. */
	readonly purpose?: string;
	/** Where to find the value, or how to choose one. */
	readonly help?: string;
	readonly example?: string;
	/** Why the template cannot be created without it. */
	readonly whyRequired?: string;
}

interface Rule {
	readonly test: (name: string, format: string | undefined) => boolean;
	readonly guide: ParameterGuide;
}

const named = (...names: string[]) => (name: string) => names.includes(name);
const suffix = (...ends: string[]) => (name: string) => ends.some(end => name.endsWith(end));

const GLOBAL_NAME = 'It must be unique across the whole cloud, not only your account, because it becomes part of a public DNS name. Add a short suffix such as your initials or a number to make a clash unlikely.';

const RULES: readonly Rule[] = [
	{
		test: named('subscription_id'),
		guide: {
			purpose: 'The Azure subscription the resources are billed to and created in.',
			help: 'Portal: Subscriptions, copy Subscription ID. CLI: az account show --query id -o tsv (the current one) or az account list -o table.',
			example: '00000000-0000-0000-0000-000000000000',
			whyRequired: 'Every Azure resource belongs to a subscription, and only you know which one to use.',
		},
	},
	{
		test: named('tenant_id'),
		guide: {
			purpose: 'Your Microsoft Entra tenant (directory) ID.',
			help: 'Portal: Microsoft Entra ID, Overview, Tenant ID. CLI: az account show --query tenantId -o tsv.',
			example: '00000000-0000-0000-0000-000000000000',
			whyRequired: 'Identity settings are tied to your directory, which only you can name.',
		},
	},
	{
		test: named('project', 'project_id'),
		guide: {
			purpose: 'ID of the Google Cloud project the resources are created in.',
			help: 'Console: the project picker shows the ID column (not the name or number). CLI: gcloud projects list, or gcloud config get-value project for the current one.',
			example: 'my-project-123456',
			whyRequired: 'Every Google Cloud resource belongs to a project, and only you know which one to use.',
		},
	},
	{
		test: named('org_id', 'organization_id', 'organization'),
		guide: {
			purpose: 'Numeric ID of your Google Cloud organisation.',
			help: 'CLI: gcloud organizations list (ID column). Console: IAM & Admin, Settings.',
			example: '123456789012',
			whyRequired: 'Organisation-level policies attach to the organisation, which only you can name.',
		},
	},
	{
		test: named('account_id', 'aws_account_id'),
		guide: {
			purpose: 'The 12-digit AWS account ID.',
			help: 'Console: the account menu at the top right. CLI: aws sts get-caller-identity --query Account --output text.',
			example: '123456789012',
			whyRequired: 'Account-scoped resources need to know which AWS account they belong to.',
		},
	},
	{
		test: named('billing_account', 'billing_account_id'),
		guide: {
			purpose: 'The Google Cloud billing account new projects are charged to.',
			help: 'Console: Billing, Manage billing accounts. CLI: gcloud billing accounts list.',
			example: '012345-6789AB-CDEF01',
		},
	},
	{
		test: (name, format) => format === 'naming-prefix' || named('prefix', 'name_prefix')(name),
		guide: {
			purpose: 'A short word added to the start of every resource name so this architecture\'s resources are easy to find and do not clash with others.',
			help: 'Your choice. Use lowercase letters, digits and hyphens, start with a letter, 24 characters at most. A project or environment name works well.',
			example: 'shop-dev',
		},
	},
	{
		test: (name) => name === 'location' || name.endsWith('_location'),
		guide: {
			purpose: 'The Azure region resources are created in.',
			help: 'Use the short name, such as uksouth, not the display name. CLI: az account list-locations --query "[].name" -o tsv.',
			example: 'uksouth',
		},
	},
	{
		test: (name, format) => format === 'region' || name === 'region' || name.endsWith('_region'),
		guide: {
			purpose: 'The cloud region resources are created in.',
			help: 'Use the region code. Azure: az account list-locations --query "[].name" -o tsv. AWS: aws ec2 describe-regions --query "Regions[].RegionName" --output text. Google Cloud: gcloud compute regions list.',
			example: 'eu-west-2',
		},
	},
	{
		test: (name, format) => format === 'cidr' || /(^|_)cidrs?(_|$)|address_space|address_prefix/.test(name),
		guide: {
			purpose: 'A private IPv4 address range, written as address/prefix length.',
			help: 'Pick a range you do not use in any network you will connect to (peering, VPN or on-premises). Ask your network team if unsure. /16 holds about 65,000 addresses, /24 about 250.',
			example: '10.20.0.0/16',
			whyRequired: 'Address ranges must not overlap your existing networks, and only you know which ranges are free.',
		},
	},
	{
		test: (name) => /ssh.*(public_)?key|public_key/.test(name),
		guide: {
			purpose: 'The public half of an SSH key pair. It is installed on the machines so you can sign in; the private key stays on your computer.',
			help: 'Create a pair with ssh-keygen -t rsa -b 4096 -f ~/.ssh/cloudforge, then paste the one-line contents of ~/.ssh/cloudforge.pub (Windows: type %USERPROFILE%\\.ssh\\cloudforge.pub). Never paste the private file.',
			example: 'ssh-rsa AAAAB3NzaC1yc2E... you@laptop',
			whyRequired: 'The machines allow key sign-in only, so a public key is needed to create them.',
		},
	},
	{
		test: named('kubeconfig', 'kubeconfig_path', 'config_path'),
		guide: {
			purpose: 'Path to the kubeconfig file Terraform uses to reach your cluster. Its current context decides which cluster is changed.',
			help: 'Default: ~/.kube/config (Windows: %USERPROFILE%\\.kube\\config). Get one with az aks get-credentials, aws eks update-kubeconfig or gcloud container clusters get-credentials. Check with kubectl config current-context.',
			example: '~/.kube/config',
		},
	},
	{
		test: named('namespace'),
		guide: {
			purpose: 'The Kubernetes namespace the resources are created in.',
			help: 'Lowercase letters, digits and hyphens. List existing namespaces with kubectl get namespaces.',
			example: 'shop',
		},
	},
	{
		test: suffix('_arn'),
		guide: {
			purpose: 'The Amazon Resource Name of an existing AWS resource this template uses.',
			help: 'Open the resource in the AWS console and copy its ARN from the details page. ARNs start with arn:aws:.',
			example: 'arn:aws:iam::123456789012:role/Example',
			whyRequired: 'The template connects to something that already exists in your account, and only you know which one.',
		},
	},
	{
		test: (name) => /(object|principal|group)_id$/.test(name),
		guide: {
			purpose: 'The object ID of a Microsoft Entra user, group or service principal.',
			help: 'Portal: Microsoft Entra ID, Users or Groups, open it and copy Object ID. CLI: az ad group show --group "<name>" --query id -o tsv (user: az ad user show --id you@domain --query id -o tsv).',
			example: '00000000-0000-0000-0000-000000000000',
			whyRequired: 'Azure grants access by object ID, and only you know which person or group should have it.',
		},
	},
	{
		test: (name) => /(^|_)(certificate|cert)(_|$)/.test(name),
		guide: {
			purpose: 'A TLS certificate for your domain, used to serve HTTPS.',
			help: 'Issue or import the certificate in your cloud\'s certificate service first (Key Vault, ACM or Certificate Manager), then copy its ID from that service.',
			whyRequired: 'HTTPS needs a certificate for your own domain, and only you can issue one for it.',
		},
	},
	{
		test: (name) => /bucket(_name)?$/.test(name),
		guide: {
			purpose: 'The name of a storage bucket.',
			help: 'Bucket names are global: 3-63 lowercase letters, digits and hyphens. ' + GLOBAL_NAME,
			example: 'shop-assets-123456',
			whyRequired: 'Bucket names are shared across every customer of the cloud, so CloudForge cannot pick one that is guaranteed to be free.',
		},
	},
	{
		test: (name) => /(vault|registry|storage_account|server|web_app|app)_name$/.test(name),
		guide: {
			purpose: 'The name of a resource this template creates.',
			help: GLOBAL_NAME,
			whyRequired: 'This name becomes a public DNS name, so CloudForge cannot pick one that is guaranteed to be free.',
		},
	},
	{
		test: (name) => /(^|_)(hostname|domain|fqdn)s?$/.test(name),
		guide: {
			purpose: 'A DNS name in a domain you control.',
			help: 'Use a name inside a DNS zone you own. After creating, point it at the address the template outputs.',
			example: 'app.example.com',
			whyRequired: 'Only you know which domain the service should answer on.',
		},
	},
	{
		test: (name) => name.startsWith('enable_') || name.startsWith('create_'),
		guide: {
			purpose: 'Turns an optional part of the template on or off.',
			help: 'Optional parts are usually off because they cost more or change routing. Turn this On when you need it; you can change it later in terraform.tfvars.',
		},
	},
	{
		test: (name) => name.endsWith('retention_days') || name.endsWith('retention_in_days'),
		guide: {
			purpose: 'How many days logs are kept. Longer retention costs more storage.',
			help: 'Your choice. 30 is a common default; check your organisation\'s retention policy for production.',
			example: '30',
		},
	},
	{
		test: named('tags', 'labels', 'common_tags'),
		guide: {
			purpose: 'Key and value pairs added to every resource, for cost reports and ownership.',
			help: 'One key=value per line, for example owner=you and env=dev. Use your organisation\'s tagging rules if it has them.',
			example: 'env=dev',
		},
	},
];

/** Built-in guidance for a variable name, or an empty object when nothing matches. */
export function guideFor(name: string, format?: string): ParameterGuide {
	const lower = name.toLowerCase();
	return RULES.find(rule => rule.test(lower, format))?.guide ?? {};
}

/** Why a field with no default must be filled in, when neither the author nor the guide says. */
export const DEFAULT_WHY_REQUIRED = 'The template has no default for this value, because it is specific to you or your account. Terraform cannot plan without it.';
