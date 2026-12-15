import { downloadedCatalogue, loadCatalogue, paletteEntries } from './catalogue.ts';
import type { CatalogueEntry, Provider } from './model.ts';

export const identitySources = ['azuread','azure','aws','gcp'] as const;
export type IdentitySource = typeof identitySources[number];
export const sourceNames = { azuread: 'Microsoft Entra ID', azure: 'AzureRM', aws: 'AWS', gcp: 'Google Cloud' };
const directoryTypes = ['azuread_application_registration','azuread_application','azuread_service_principal','azuread_application_federated_identity_credential'];
const directoryReads = ['azuread_application','azuread_service_principal','azuread_client_config'];

export function identityCategory(type: string) {
 if (/^(?:azuread_application_federated_identity_credential|azurerm_federated_identity_credential|aws_iam_(?:openid_connect_provider|saml_provider)|aws_eks_pod_identity_association|google_iam_workload_identity_pool(?:_provider)?)$/.test(type)) return 'Trust and federation';
 if (/^(?:azuread_application(?:_registration)?|azuread_service_principal|azuread_client_config)$/.test(type)) return 'Directory applications';
 if (/^(?:azurerm_user_assigned_identity|aws_iam_(?:role|instance_profile)|google_service_account)$/.test(type)) return 'Workload identities';
 if (/^(?:azurerm_role_(?:assignment|definition)|aws_iam_(?:role_policy(?:_attachment)?|policy)|google_(?:project_iam_(?:member|binding|custom_role)|service_account_iam_member))$/.test(type)) return 'Permissions';
 return undefined;
}

export function identityScope(type: string) {
 if (type.startsWith('azuread_')) return 'Directory';
 if (type.startsWith('aws_iam_')) return 'Account';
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

function directoryEntry(type:string,blockKind:'resource'|'data',version:string):CatalogueEntry {
 return {
   type, blockKind, label: type.slice(8).replaceAll('_',' ').replace(/\b\w/g, l => l.toUpperCase()),
   icon: 'icon-library/thesvg/azure-app-registrations.svg', fields: [], service: 'Microsoft Entra ID',
   category: 'Security & Identity', providerSource: 'hashicorp/azuread', providerVersion: version,
  };
}

export function directoryLookup(type:string,selector:string,version:string) {
 if (!['azuread_application','azuread_service_principal'].includes(type)
   || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(selector)
   || !/^\d+\.\d+\.\d+$/.test(version)) return undefined;
 return {entry:directoryEntry(type,'data',version),settings:{object_id:selector}};
}
