import { federationProblem } from './identityPatterns.ts';
import { identityCategory } from './identityCatalogue.ts';
import { identityPort } from './identityPorts.ts';
import { resourceDefinition } from './fixture.ts';
import { bindingKey, bindingTarget } from './fieldBindings.ts';
import type { Architecture, Resource } from './model.ts';
import { grantSummaries, serviceRoles } from './roleLibrary.ts';

export interface IdentityIssue {id:string; severity:'error'|'warning'; message:string; }
const typeOf=(r:Resource)=>resourceDefinition(r).type;
export function identityReview(a: Architecture) {
 return a.resources.filter(r=>identityCategory(typeOf(r)) || r.blocks.some(b=>b.type==='identity'||b.type==='service_account') ||
  Object.keys(r.settings).some(k=>identityPort(typeOf(r),k))).map(r=>({
   id:r.id, type:typeOf(r), provider:r.meta?.provider || typeOf(r).split('_')[0],
   purpose:r.blockKind==='data'?'Lookup':identityCategory(typeOf(r))??'Attachment',
   role:[r.settings.role_definition_name,r.settings.role].find(value=>value&&/^[A-Za-z0-9 ._/-]{1,96}$/.test(value)),
   references:Object.entries(r.resourceRefs??{}).flatMap(([key,binding])=>{
    const target=bindingTarget(key);
    return target && (target.kind==='setting'||target.kind==='block') && identityPort(typeOf(r),target.name)
     ? binding.refs.map(ref=>target.name+' ← '+ref.attribute) : [];
   })
  }));
}

export function identityIssues(a: Architecture) {
 const issues:IdentityIssue[]=[];
 const directory = a.resources.filter(r=>r.catalogue?.type.startsWith('azuread_'));
 const releases = new Set(directory.map(r=>r.catalogue?.providerVersion).filter(Boolean));
 if(releases.size>1) issues.push({id:directory[0].id,severity:'error',message:'Directory resources require different releases. Reconcile them with the architecture lock before planning.'});
 const byId=new Map(a.resources.map(r=>[r.id,r]));
 const bindings=new Set(a.resources.filter(r=>typeOf(r)==='google_project_iam_binding').map(r=>JSON.stringify([r.meta?.provider,r.settings.project,r.settings.role])));
 for(const r of a.resources) {
  if(r.blockKind==='data') continue;
  const t=typeOf(r), s=r.settings;
  const warn=(message:string,severity:IdentityIssue['severity']='warning')=>issues.push({id:r.id,message,severity});
  if (t==='google_project_iam_member' && s.role && bindings.has(JSON.stringify([r.meta?.provider,s.project,s.role]))) {
   warn('This role already has an authoritative IAM binding. Choose one ownership model.','error');
  }
  if(t==='azuread_application_federated_identity_credential'||t==='azurerm_federated_identity_credential'){
   const issue=federationProblem(s);
   if(issue) warn(issue, r.hasSource || Object.values(s).some(value=>value.startsWith('var.')) ? 'warning' : 'error');
  }
  if(t==='google_iam_workload_identity_pool_provider'){
   if(!s.attribute_condition?.trim()) warn('Restrict workload pool trust to the intended subject or account.');
   if(!s.attribute_mapping?.trim()) warn('Verify the subject mapping for this workload pool provider.');
  }
  if(t==='aws_iam_role' && s.assume_role_policy?.includes('AssumeRoleWithWebIdentity')){
   try {
    const policy=JSON.parse(s.assume_role_policy);
    for(const statement of [policy.Statement].flat()) {
     if(![statement?.Action].flat().includes('sts:AssumeRoleWithWebIdentity')) continue;
     const equals=statement.Condition?.StringEquals;
     const exact=(claim:string)=>Object.entries(equals??{}).some(([key,value])=>key.endsWith(':'+claim)&&typeof value==='string'&&!!value&&!/[?*]/.test(value));
     if(!exact('sub')||!exact('aud')||!statement.Principal?.Federated) warn('Review federation issuer, audience and exact subject before trusting this workload.', r.hasSource?'warning':'error');
    }
   }catch{ warn('The trust expression requires engine review.'); }
  }
  if(identityCategory(t)) {
   if(/^(allUsers|allAuthenticatedUsers)$/.test(s.member)) warn('Public access. Review who can use this resource.');
   if(/^(owner|contributor|user access administrator|roles\/(owner|editor)|.*administratoraccess)$/i.test(s.role_definition_name||s.role||s.policy_arn||'')) warn('Broad administrative access. Review the exact role and scope.');
  }
  for(const [key,b] of Object.entries(r.resourceRefs??{})) {
   const field=bindingTarget(key);
   if(!field || (field.kind!=='setting'&&field.kind!=='block')) continue;
   const port=identityPort(t,field.name);
   if(!port) continue;
   for(const ref of b.refs) {
    const source=byId.get(ref.resourceId);
    if(!source||source.provider!==r.provider||port.attributes[typeOf(source)]!==ref.attribute) {
     warn('Incompatible identity identifier for '+field.name+'. Choose its typed reference.','error'); continue;
    }
    if(t==='azurerm_role_assignment'&&typeOf(source)==='azuread_service_principal') {
     warn('Confirm that the principal belongs to the directory of the target subscription.');
    }
   }
  }
 }
 for(const summary of grantSummaries(a)) {
  const r=summary.grant, t=typeOf(r);
  const warn=(message:string,severity:IdentityIssue['severity']='warning')=>issues.push({id:r.id,message,severity});
  const target=summary.targetId?byId.get(summary.targetId):undefined;
  const hasValue=(field:string)=>!!r.settings[field]?.trim()||!!r.resourceRefs?.[bindingKeyFor(field)]||!!r.terraformExtras?.attrs[field];
  if(t==='azurerm_role_assignment'){
   if(!hasValue('scope')) warn('Choose the scope this role assignment applies to.');
   if(!hasValue('principal_id')) warn('Choose the identity that receives this role.');
   if(!hasValue('role_definition_name')&&!hasValue('role_definition_id')) warn('Choose a role for this assignment.');
  }
  if(t==='azurerm_cosmosdb_sql_role_assignment'){
   if(!hasValue('scope')||!hasValue('account_name')) warn('Choose the Cosmos DB account this data role applies to.');
   if(!hasValue('principal_id')) warn('Choose the identity that receives this data role.');
   if(!hasValue('role_definition_id')) warn('Choose a Cosmos DB data role.');
  }
  if(t==='azuread_directory_role_assignment'){
   if(!hasValue('principal_object_id')) warn('Choose the identity that receives this directory role.');
   if(!hasValue('role_id')) warn('Choose a directory role.');
   if(/Global Administrator|Privileged Role Administrator|Privileged Authentication Administrator/.test(summary.role)) warn(summary.role+' is a highly privileged directory role for a workload. Prefer a narrower role.');
  }
  const role=serviceRoles.find(entry=>entry.provider!=='aws'&&entry.role===summary.role);
  if(role&&target&&role.targets.length&&!role.targets.includes(typeOf(target))) warn(role.role+' is not designed for '+typeOf(target)+'. Check the role and scope.');
  if(target&&typeOf(target)==='azurerm_key_vault'&&/^Key Vault /.test(summary.role)&&!/^true$/i.test(target.settings.rbac_authorization_enabled??target.settings.enable_rbac_authorization??'')) {
   warn('Key vault '+target.name+' uses access policies. Set rbac_authorization_enabled = true so '+summary.role+' takes effect.');
  }
  if(summary.principalId&&!byId.has(summary.principalId)) warn('The identity this grant references is no longer in the architecture.','error');
 }
 return issues;
}
const bindingKeyFor=(name:string)=>bindingKey({kind:'setting',name});
