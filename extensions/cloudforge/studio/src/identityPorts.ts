import type { AttrDef } from './cloudlab-core/catalog/types.ts';

type Relationship = 'Attachment' | 'Grant' | 'Trust' | 'Principal' | 'Policy' | 'Impersonation';
type Port = { relation: Relationship; attributes: Record<string,string> };
function port(relation:Relationship, attributes:Record<string,string>):Port {return {relation,attributes};}

const application = {azuread_application:'client_id',azuread_application_registration:'client_id'};
const roles = {aws_iam_role:'arn'};
const grants = {google_service_account:'member'};
const ports:Record<string,Record<string,Port>> = {
 azuread_service_principal:{client_id:port('Principal',application)},
 azuread_application_federated_identity_credential:{application_id:port('Trust',{azuread_application_registration:'id',azuread_application:'id'})},
 azurerm_federated_identity_credential:{user_assigned_identity_id:port('Trust',{azurerm_user_assigned_identity:'id'}),parent_id:port('Trust',{azurerm_user_assigned_identity:'id'})},
 azurerm_role_assignment:{
  principal_id:port('Grant',{azuread_service_principal:'object_id',azurerm_user_assigned_identity:'principal_id'}),
  scope:port('Grant',{azurerm_resource_group:'id',azurerm_storage_account:'id',azurerm_storage_container:'resource_manager_id',azurerm_key_vault:'id',azurerm_container_registry:'id',azurerm_virtual_network:'id'}),
 },
 aws_instance:{iam_instance_profile:port('Attachment',{aws_iam_instance_profile:'name'})},
 aws_lambda_function:{role:port('Attachment',roles)},
 aws_iam_instance_profile:{role:port('Attachment',{aws_iam_role:'name'})},
 aws_iam_role_policy_attachment:{role:port('Policy',{aws_iam_role:'name'}),policy_arn:port('Policy',{aws_iam_policy:'arn'})},
 aws_ecs_task_definition:{task_role_arn:port('Attachment',roles),execution_role_arn:port('Attachment',roles)},
 google_iam_workload_identity_pool_provider:{workload_identity_pool_id:port('Trust',{google_iam_workload_identity_pool:'workload_identity_pool_id'})},
 google_project_iam_member:{member:port('Grant',grants)},
 google_service_account_iam_member:{member:port('Impersonation',grants),service_account_id:port('Impersonation',{google_service_account:'name'})},
 google_storage_bucket_iam_member:{member:port('Grant',grants),bucket:port('Grant',{google_storage_bucket:'name'})},
 google_compute_instance:{email:port('Attachment',{google_service_account:'email'})},
 google_cloud_run_v2_service:{service_account:port('Attachment',{google_service_account:'email'})},
};
export function identityPort(type:string,field:string):Port|undefined {
 if (field==='identity_ids' && type.startsWith('azurerm_')) return port('Attachment',{azurerm_user_assigned_identity:'id'});
 return Object.hasOwn(ports,type) && Object.hasOwn(ports[type],field) ? ports[type][field] : undefined;
}
export function identityField(type:string,name:string,field?:AttrDef):AttrDef|undefined {
 const mapping=identityPort(type,name);
 if (!mapping || field?.sensitive || field?.readOnly) return field;
 return {...(field ?? {name,type:name==='identity_ids'?'list':'string',description:mapping.relation}),refTypes:Object.keys(mapping.attributes),refAttr:Object.values(mapping.attributes)[0]};
}
export function identityFields(type:string) {
 return Object.hasOwn(ports,type)?Object.keys(ports[type]):[];
}
