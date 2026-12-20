import { downloadedCatalogue, loadCatalogue, paletteEntries } from './catalogue.ts';
import type { CatalogueEntry, Provider } from './model.ts';
import { entraIcon, identityIcon } from './identityIcons.ts';

export const identitySources = ['azuread','azure','aws','gcp'] as const;
export type IdentitySource = typeof identitySources[number];
export const sourceNames = { azuread: 'Microsoft Entra ID', azure: 'AzureRM', aws: 'AWS', gcp: 'Google Cloud' };
const directoryTypes = ['azuread_application_registration','azuread_application','azuread_service_principal','azuread_application_federated_identity_credential','azuread_group','azuread_group_member','azuread_app_role_assignment','azuread_directory_role','azuread_directory_role_assignment'];
const directoryReads = ['azuread_application','azuread_service_principal','azuread_client_config','azuread_group'];

export function identityCategory(type: string) {
 if (/^(?:azuread_application_federated_identity_credential|azurerm_federated_identity_credential|aws_iam_(?:openid_connect_provider|saml_provider)|aws_eks_pod_identity_association|google_iam_workload_identity_pool(?:_provider)?)$/.test(type)) return 'Trust and federation';
 if (/^(?:azuread_application(?:_registration)?|azuread_service_principal|azuread_client_config)$/.test(type)) return 'Directory applications';
 if (/^(?:azurerm_user_assigned_identity|aws_iam_(?:role|instance_profile)|google_service_account)$/.test(type)) return 'Workload identities';
 if (/^(?:azurerm_role_(?:assignment|definition)|azurerm_pim_(?:active|eligible)_role_assignment|azurerm_cosmosdb_sql_role_(?:assignment|definition)|azuread_app_role_assignment|azuread_directory_role(?:_assignment)?|aws_iam_(?:(?:role|user|group)_policy(?:_attachment)?|policy(?:_attachment)?)|google_(?:project_iam_custom_role|(?:project|folder|organization)_iam_binding|[a-z0-9_]+_iam_member))$/.test(type)) return 'Permissions';
 if (/^(?:azuread_group(?:_member)?|aws_iam_(?:user|group|group_membership|user_group_membership))$/.test(type)) return 'Users and groups';
 return undefined;
}

export function identityScope(type: string) {
 if (type.startsWith('azuread_')) return 'Directory';
 if (type.startsWith('aws_iam_')) return 'Account';
 if (/^google_(?!project_|service_account$|iam_workload)[a-z0-9_]+_iam_(?:member|binding)$/.test(type)) return 'Resource';
 if (type.startsWith('google_')) return 'Project';
 if (type.startsWith('azurerm_role_')) return 'Azure scope';
 return 'Resource';
}

export function directoryEntries(): CatalogueEntry[] {
 const snapshot = downloadedCatalogue('azuread');
 if (!snapshot) return [];
 return (['resource','data'] as const).flatMap(blockKind => {
  const data = blockKind === 'data';
  const allowed = data ? directoryReads : directoryTypes;
  const types = data ? [...new Set(snapshot.dataSources ?? [])] : snapshot.resources;
  return types.filter(type => allowed.includes(type)).map(type => directoryEntry(type, blockKind, snapshot.version));
 });
}

export interface IdentityChoice { source: IdentitySource; provider: Provider; entry: CatalogueEntry; }
export async function identityEntries(source:IdentitySource):Promise<IdentityChoice[]> {
 if (source === 'azuread') return directoryEntries().map(entry=>({source,provider:'azure',entry}));
 const snapshot = await loadCatalogue(source);
 const items = paletteEntries(source, snapshot.entries).filter(entry => identityCategory(entry.type));
 const reads = downloadedCatalogue(source)?.dataSources ?? [];
 return [...items, ...items.filter(item => reads.includes(item.type)).map(item => ({...item,blockKind:'data' as const,fields:[]}))]
  .map(entry=>({source,provider:source,entry}));
}

/** Catalogue entry for a Microsoft Entra resource type, at the downloaded azuread version when there is one. */
export function directoryResourceEntry(type:string):CatalogueEntry|undefined {
 if (!type.startsWith('azuread_')) return undefined;
 return directoryEntry(type,'resource',downloadedCatalogue('azuread')?.version ?? '');
}

function directoryEntry(type:string,blockKind:'resource'|'data',version:string):CatalogueEntry {
 return {
   type, blockKind, label: type.slice(8).replaceAll('_',' ').replace(/\b\w/g, l => l.toUpperCase()),
   icon: identityIcon(type) ?? entraIcon, fields: [], service: 'Microsoft Entra ID',
   category: 'Security & Identity', providerSource: 'hashicorp/azuread', providerVersion: version,
  };
}

export function directoryLookup(type:string,selector:string,version:string) {
 if (!['azuread_application','azuread_service_principal'].includes(type)
   || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(selector)
   || !/^\d+\.\d+\.\d+$/.test(version)) return undefined;
 return {entry:directoryEntry(type,'data',version),settings:{object_id:selector}};
}
