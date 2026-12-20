import type { AttrDef } from './cloudlab-core/catalog/types.ts';
import { azurePrincipalSources, azureScopeTargets, gcpMemberTargets } from './roleLibrary.ts';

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
 aws_instance:{iam_instance_profile:port('Attachment',{aws_iam_instance_profile:'name'})},
 aws_lambda_function:{role:port('Attachment',roles)},
 aws_iam_instance_profile:{role:port('Attachment',{aws_iam_role:'name'})},
 aws_iam_role_policy_attachment:{role:port('Policy',{aws_iam_role:'name'}),policy_arn:port('Policy',{aws_iam_policy:'arn'})},
 aws_iam_role_policy:{role:port('Policy',{aws_iam_role:'name'})},
 aws_eks_cluster:{role_arn:port('Attachment',roles)},
 aws_eks_node_group:{node_role_arn:port('Attachment',roles)},
 aws_eks_pod_identity_association:{role_arn:port('Attachment',roles)},
 aws_codebuild_project:{service_role:port('Attachment',roles)},
 aws_sfn_state_machine:{role_arn:port('Attachment',roles)},
 aws_glue_job:{role_arn:port('Attachment',roles)},
 aws_sagemaker_notebook_instance:{role_arn:port('Attachment',roles)},
 aws_batch_compute_environment:{service_role:port('Attachment',roles)},
 aws_ecs_task_definition:{task_role_arn:port('Attachment',roles),execution_role_arn:port('Attachment',roles)},
 google_iam_workload_identity_pool_provider:{workload_identity_pool_id:port('Trust',{google_iam_workload_identity_pool:'workload_identity_pool_id'})},
 google_project_iam_member:{member:port('Grant',grants)},
 google_cloudfunctions_function:{service_account_email:port('Attachment',{google_service_account:'email'})},
 google_compute_instance:{email:port('Attachment',{google_service_account:'email'})},
 google_cloud_run_v2_service:{service_account:port('Attachment',{google_service_account:'email'})},
};
let generated:Record<string,Record<string,Port>>|undefined;
/** Role assignment and resource-level IAM member ports come from the role library. */
function libraryPorts() {
 if (generated) return generated;
 const cosmos={azurerm_cosmosdb_account:'id'};
 generated={
  azurerm_role_assignment:{principal_id:port('Grant',azurePrincipalSources()),scope:port('Grant',azureScopeTargets())},
  azurerm_cosmosdb_sql_role_assignment:{principal_id:port('Grant',azurePrincipalSources()),scope:port('Grant',cosmos),account_name:port('Grant',{azurerm_cosmosdb_account:'name'}),resource_group_name:port('Attachment',{azurerm_resource_group:'name'})},
  azuread_directory_role_assignment:{principal_object_id:port('Grant',{...azurePrincipalSources(),azuread_group:'object_id',azuread_user:'object_id'}),role_id:port('Grant',{azuread_directory_role:'template_id',azuread_custom_directory_role:'object_id'})},
 };
 for (const [type,fields] of Object.entries(gcpMemberTargets())) {
  generated[type]={member:port('Grant',grants),...Object.fromEntries(Object.entries(fields).map(([field,target])=>[field,port('Grant',{[target.type]:target.attribute})]))};
 }
 generated.google_service_account_iam_member={...generated.google_service_account_iam_member,member:port('Impersonation',grants),service_account_id:port('Impersonation',{google_service_account:'name'})};
 return generated;
}
function portsFor(type:string):Record<string,Port>|undefined {
 const library=libraryPorts();
 return Object.hasOwn(library,type)?library[type]:Object.hasOwn(ports,type)?ports[type]:undefined;
}
export function identityPort(type:string,field:string):Port|undefined {
 if (field==='identity_ids' && type.startsWith('azurerm_')) return port('Attachment',{azurerm_user_assigned_identity:'id'});
 const found=portsFor(type);
 return found && Object.hasOwn(found,field) ? found[field] : undefined;
}
export function identityField(type:string,name:string,field?:AttrDef):AttrDef|undefined {
 const mapping=identityPort(type,name);
 if (!mapping || field?.sensitive || field?.readOnly) return field;
 return {...(field ?? {name,type:name==='identity_ids'?'list':'string',description:mapping.relation}),refTypes:Object.keys(mapping.attributes),refAttr:Object.values(mapping.attributes)[0]};
}
export function identityFields(type:string) {
 return Object.keys(portsFor(type)??{});
}
