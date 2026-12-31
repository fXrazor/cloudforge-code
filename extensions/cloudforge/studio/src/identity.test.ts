import test from 'node:test';
import assert from 'node:assert/strict';
import { importTerraform, generate, usedProviders } from './cloudlab-core/terraform.ts';

const data = 'data "azuread_service_principal" "existing" {\n display_name = "demo"\n}';
const grant = 'resource "azurerm_role_assignment" "read" {\n principal_id = var.principal_id\n}';
function project(text:string) { return importTerraform({'main.tf':text},'identity').project; }

test('only infrastructure using Entra contributes the directory provider', () => {
 for (const text of ['', '# azuread_application', 'resource "aws_iam_role" "team" {}', grant, 'resource "azurerm_user_assigned_identity" "worker" {}']) {
  const files=generate(project(text)).files;
  assert.doesNotMatch(files['versions.tf'] + files['providers.tf'], /azuread/);
 }
 assert.deepEqual(usedProviders(project(data)), ['azuread']);
 const mixed=project('terraform {\n required_providers {\n azuread = { source = "hashicorp/azuread", version = "= 3.9.0" }\n }\n}\n'+data+'\n'+grant);
 assert.deepEqual(usedProviders(mixed), ['azuread','azurerm']);
 assert.match(generate(mixed).files['versions.tf'], /3\.9\.0/);
 assert.doesNotMatch(generate(project(data)).files['providers.tf'] ?? '',/subscription|azurerm|region/);
});

test('explicit local name, alias and module providers map survive projection', () => {
 const p=project('terraform {\n required_providers {\n directory = { source = "hashicorp/azuread", version = "~> 3.9" }\n }\n}\nprovider "directory" {\n alias = "partner"\n tenant_id = var.partner\n}\n'+data.replace(' display_name', ' provider = directory.partner\n display_name')+'\nmodule "work" {\n source = "./child"\n providers = { azuread = directory.partner }\n}');
 const f=generate(p).files;
 assert.match(f['versions.tf'], /directory\s*=/);
 assert.equal(f['versions.tf'].match(/hashicorp\/azuread/g)?.length,1);
 assert.match(f['providers.tf'], /tenant_id\s*=\s*var.partner/);
 assert.match(f['main.tf'], /provider\s*=\s*directory.partner/);
 assert.match(f['main.tf'], /azuread\s*=\s*directory.partner/);
});

import { directoryEntries, identityCategory, identityScope } from './identityCatalogue.ts';
import { registerServiceTypes } from './catalogue.ts';
test('directory collection separates locked data, managed and privileged types', () => {
 registerServiceTypes([{provider:'azuread',version:'3.9.0',resources:['azuread_service_principal','azuread_user','azurerm_subscription'],dataSources:['azuread_service_principal']}]);
 const types = directoryEntries();
 assert.equal(types.length,2);
 assert.equal(types[1].blockKind,'data');
 assert.equal(types[0].providerSource,'hashicorp/azuread');
 assert.equal(identityCategory('aws_iam_instance_profile'),'Workload identities');
 assert.equal(identityScope('azuread_application'),'Directory');
 assert.equal(identityScope('aws_iam_role'),'Account');
 assert.equal(identityCategory('aws_iam_access_key'),undefined);
 registerServiceTypes([]);
});

import { createHistory, historyReducer, type Resource, type Architecture } from './model.ts';
import { terraformCode } from './terraformProjection.ts';
import { fieldDefinition, eligibleReferenceTargets, resourceRefBindingIssue } from './fieldBindings.ts';
import { applyLockedAttribute, expressionChoiceError, expressionResourceChoices } from './referenceChoices.ts';
import { formatStructuredExpression, parseStructuredExpression } from './structuredExpression.ts';

function item(type:string,id:string):Resource {
 return {id,name:id,terraformName:id,kind:'generic',provider:type.startsWith('aws_')?'aws':type.startsWith('google_')?'gcp':'azure',
 catalogue:{type,label:type,category:'Identity',icon:'',service:'',fields:[]},region:'',settings:{},blocks:[],positions:{visual:{x:0,y:0},technical:{x:0,y:0}}};
}
function graph(...resources:Resource[]):Architecture { return {name:'Example',resources,items:[],connections:[]}; }
test('identity ports use the right ID, reject mismatched IDs and undo a grant',()=>{
 const app=item('azuread_application_registration','worker');
 const sp=item('azuread_service_principal','principal');
 const role=item('azurerm_role_assignment','read');
 const a=graph(app,sp,role,item('azurerm_user_assigned_identity','uai'));
 let h=createHistory(a);
 const link=(id:string,name:string,resourceId:string,attribute:string)=>historyReducer(h,{type:'bindResourceRef',id,target:{kind:'setting',name},refs:[{resourceId,attribute}]});
 h=link(sp.id,'client_id',app.id,'client_id');
 assert.match(terraformCode(h.present),/client_id\s*=\s*azuread_application_registration.worker.client_id/);
 assert.equal(link(role.id,'principal_id',sp.id,'client_id').present,h.present);
 h=link(role.id,'principal_id',sp.id,'object_id');
 assert.match(terraformCode(h.present),/principal_id\s*=\s*azuread_service_principal.principal.object_id/);
 const undone=historyReducer(h,{type:'undo'});
 assert.doesNotMatch(terraformCode(undone.present),/principal_id\s*=/);
 assert.equal(terraformCode(historyReducer(undone,{type:'redo'}).present),terraformCode(h.present));
});
test('AWS and Google attachments select the appropriate endpoints',()=>{
 for(const [type,key,source,attribute] of [['aws_instance','iam_instance_profile','aws_iam_instance_profile','name'],['aws_lambda_function','role','aws_iam_role','arn'],['google_project_iam_member','member','google_service_account','member']]){
  const target=item(type,'t');const s=item(source,'s');
  const eligible=eligibleReferenceTargets(graph(target,s),target,fieldDefinition(target,{kind:'setting',name:key}));
  assert.equal(eligible[0]?.attribute,attribute);
 }
});

import { identityIssues, identityReview } from './identityReview.ts';
test('review flags authoritative replacement, explicit admin roles and risky trust',()=>{
 const grant=item('google_project_iam_member','read');
 grant.settings={project:'test',member:'allUsers',role:'roles/owner'};
 const other=item('google_project_iam_binding','binding');
 other.settings={project:'test',role:'roles/owner'};
 const issues=identityIssues(graph(grant,other));
 assert.ok(issues.some(i=>i.severity==='error' && /authoritative/.test(i.message)));
 assert.ok(issues.some(i=>/public/i.test(i.message)));
 assert.ok(issues.some(i=>/admin/i.test(i.message)));
 assert.equal(identityReview(graph(grant,other)).length,2);
});

import { federationProblem, patterns, patternResources } from './identityPatterns.ts';
test('claim restrictions reject unsafe subjects and mixed audiences',()=>{
 const exact={issuer:'https://token.actions.githubusercontent.com',subject:'repo:acme/app:ref:refs/heads/main',audience:'["api://AzureADTokenExchange"]'};
 assert.equal(federationProblem(exact),undefined);
 for(const change of [{subject:'repo:acme/app:*'},{issuer:'http://host'},{audience:'["*"]'},{subject:'system:serviceaccount::default'}]) assert.ok(federationProblem({...exact,...change}));
});
test('patterns use actual catalogue entries and fresh references with no directory dependency',()=>{
 for(const pattern of patterns) {
  const entries=pattern.types.map(type=>item(type,'test').catalogue!);
  const a=patternResources(pattern,entries,graph());
  const b=patternResources(pattern,entries,a);
  assert.ok(b.resources.every(r=>!a.resources.some(s=>s.id===r.id||s.name===r.name)));
  const code=terraformCode(a);
  assert.doesNotMatch(code,/azuread_|AdministratorAccess|roles\/owner/);
  assert.match(code,/principal_id|instance_profile|google_service_account|policy_arn/);
 }
});

import { azureTrust, googleTrust } from './identityPatterns.ts';
test('Kubernetes trust restricts the exact subject without an Entra dependency on managed identity',()=>{
 const r=item('azurerm_federated_identity_credential','cluster');
 const issuer='https://example.invalid/issuer';
 const result=azureTrust(r,issuer,'team','worker');
 assert.ok(result);
 assert.equal(result.subject,'system:serviceaccount:team:worker');
 assert.equal(result.audience,'["api://AzureADTokenExchange"]');
 assert.equal(azureTrust(r,issuer,'*','worker'),undefined);
 assert.equal(azureTrust(r,'http://untrusted.invalid','team','worker'),undefined);
 assert.deepEqual(usedProviders(project(terraformCode(graph({...r,settings:result})))),['azurerm']);
});
test('AWS federation to Google requires exact account and role, preserves other settings and grants no IAM membership',()=>{
 const r=item('google_iam_workload_identity_pool_provider','aws');
 r.settings.workload_identity_pool_id='example';
 assert.equal(googleTrust(r,'123','role'),undefined);
 assert.equal(googleTrust(r,'123456789012','*'),undefined);
 const patch=googleTrust(r,'123456789012','review');
 assert.ok(patch);
 assert.match(patch.settings.attribute_condition,/123456789012:assumed-role\/review\//);
 assert.equal(patch.settings.workload_identity_pool_id,'example');
 assert.equal(patch.blocks[0].values.account_id,'123456789012');
 assert.equal(googleTrust({...r,...patch},'123456789012','other'),undefined);
});

import { editableFields } from './formDefinition.ts';
import { inheritedDependencies } from './resourceHierarchy.ts';
import type { HostFormSchema } from './liveSchema.ts';
test('managed and lookup forms do not exchange fields, including across a release change',()=>{
 const sp=item('azuread_service_principal','sp');
 const schema=(kind:HostFormSchema['kind'],name:string,providerVersion:string):HostFormSchema=>({
  kind,typeName:'azuread_service_principal',providerSource:'hashicorp/azuread',providerVersion,description:'',docsUrl:'',exampleHcl:'',blocks:[],outputs:[],
  attributes:[{name,path:name,valueType:'string',access:'required',description:''}]
 });
 const forms={azuread_service_principal:schema('resource','client_id','3.10.0'),'data.azuread_service_principal':schema('dataSource','object_id','3.10.0')};
 assert.deepEqual(editableFields(sp,forms).map(f=>f.name),['client_id']);
 const lookup={...sp,blockKind:'data' as const};
 assert.deepEqual(editableFields(lookup,forms).map(f=>f.name),['object_id']);
 forms.azuread_service_principal=schema('resource','different','3.9.0');
 assert.deepEqual(editableFields(sp,forms).map(f=>f.name),['different']);
 assert.deepEqual(editableFields(lookup,forms).map(f=>f.name),['object_id']);
});
test('trust configuration stays separate from a grant and never invents an AzureAD provider',()=>{
 const workload=item('google_iam_workload_identity_pool_provider','external');
 const patch=googleTrust(workload,'123456789012','worker')!;
 const code=terraformCode(graph({...workload,...patch}));
 assert.match(code,/account_id\s*=\s*"123456789012"/);
 assert.doesNotMatch(code,/azuread_|google_project_iam_member/);
});
test('typed references survive JSON restore and remain scoped through a 1000-node graph',()=>{
 const sets=Array.from({length:500},(_,i)=>{
  const identity=item('azuread_service_principal','id'+i);
  const grant=item('azurerm_role_assignment','read'+i);
  grant.resourceRefs={'["setting","principal_id"]':{refs:[{resourceId:identity.id,attribute:'object_id'}]}};
  return [identity,grant];
 });
 for(const count of [50,500]){
  const a:Architecture=JSON.parse(JSON.stringify(graph(...sets.slice(0,count).flat())));
  assert.equal(inheritedDependencies(a).length,count);
  assert.equal(identityReview(a).length,count*2);
  assert.equal(identityIssues(a).filter(i=>i.severity==='error').length,0);
 }
});

import { missingProjectFiles } from './projectFiles.ts';
test('scaffold pins the chosen Entra release only after a directory object is placed',()=>{
 const directory=item('azuread_application_registration','app');
 directory.catalogue!.providerSource='hashicorp/azuread';
 directory.catalogue!.providerVersion='3.9.0';
 const inventory={blocks:[],files:[],unparsed:[],requiredProviders:[],hasBackend:false};
 const scaffold=(a:Architecture)=>missingProjectFiles(a,inventory).map(f=>f.contents).join('\n');
 assert.doesNotMatch(scaffold(graph(item('azurerm_user_assigned_identity','worker'))),/azuread/);
 assert.match(scaffold(graph(directory)),/3\.9\.0/);
 assert.doesNotMatch(scaffold(graph(directory)),/azurerm|azure_subscription_id/);
});

import { directoryLookup } from './identityCatalogue.ts';
test('an inventory pick only becomes a directory data source on explicit use',()=>{
 const selector='aaaaaaaa-aaaa-4000-8888-aaaaaaaaaaaa';
 const lookup=directoryLookup('azuread_service_principal',selector,'3.10.0');
 assert.ok(lookup);
 const r={...item(lookup.entry.type,'existing'),catalogue:lookup.entry,blockKind:lookup.entry.blockKind,settings:lookup.settings};
 const code=terraformCode(graph(r));
 assert.match(code,/data "azuread_service_principal"/);
 assert.match(code,/object_id\s*=\s*"aaaaaaaa-/);
 assert.doesNotMatch(code,/resource "/);
 assert.equal(directoryLookup('azuread_user',selector,'3.10.0'),undefined);
 assert.equal(directoryLookup('azuread_application','not-an-object-id','3.10.0'),undefined);
});

test('a role assignment principal can be an Active Directory user, group, or the virtual machine identity', () => {
 const grant = item('azurerm_role_assignment', 'grant');
 const user = item('azuread_user', 'ada');
 const group = item('azuread_group', 'team');
 const vm = item('azurerm_linux_virtual_machine', 'vm');
 const nic = item('azurerm_network_interface', 'nic');
 const project = item('google_project', 'proj');
 const board = graph(grant, user, group, vm, nic, project);
 const definition = fieldDefinition(grant, { kind: 'setting', name: 'principal_id' });
 const expressions = eligibleReferenceTargets(board, grant, definition).map(candidate => candidate.expression);
 assert.ok(expressions.includes('azuread_user.ada.object_id'));
 assert.ok(expressions.includes('azuread_group.team.object_id'));
 assert.ok(expressions.includes('azurerm_linux_virtual_machine.vm.identity[0].principal_id'));
 assert.ok(!expressions.some(expression => expression.startsWith('azurerm_network_interface.')));
 assert.ok(!expressions.some(expression => expression.startsWith('google_project.')));
 const dialog = expressionResourceChoices(board, grant, definition);
 assert.ok(dialog?.choices.some(choice => choice.resource.id === 'ada' && choice.attribute === 'object_id'));
 assert.ok(dialog?.choices.some(choice => choice.resource.id === 'team' && choice.attribute === 'object_id'));
 assert.ok(!dialog?.choices.some(choice => choice.resource.id === 'vm'), 'the expression builder cannot write identity[0].principal_id; the reference control still can');
 assert.ok(!dialog?.choices.some(choice => choice.resource.id === 'nic'));
});

test('a documented target on another cloud is offered, and a field with no documented target lists no resources', () => {
 const owner = item('azurerm_linux_virtual_machine', 'vm');
 const account = item('google_service_account', 'runner');
 const nic = item('azurerm_network_interface', 'nic');
 const definition = { name: 'email', type: 'string' as const, description: '', refTypes: ['google_service_account'], refAttr: 'email' };
 const board = graph(owner, account, nic);
 assert.deepEqual(eligibleReferenceTargets(board, owner, definition).map(candidate => candidate.expression), ['google_service_account.runner.email']);
 assert.equal(resourceRefBindingIssue({ refs: [{ resourceId: account.id, attribute: 'email' }] }, board, owner, definition), undefined);
 assert.match(resourceRefBindingIssue({ refs: [{ resourceId: nic.id, attribute: 'id' }] }, board, owner, definition) ?? '', /does not match/);
 const serviceAccount = item('google_service_account', 'sa');
 const project = item('google_project', 'proj');
 const googleBoard = graph(serviceAccount, project, nic);
 const projectField = fieldDefinition(serviceAccount, { kind: 'setting', name: 'project' });
 const limit = expressionResourceChoices(googleBoard, serviceAccount, projectField);
 assert.equal(limit?.constrained, true);
 assert.equal(limit?.label, 'Project');
 assert.equal(limit?.lockedAttribute, 'project_id');
 assert.deepEqual(limit?.choices.map(choice => [choice.resource.id, choice.attribute]), [['proj', 'project_id']]);
 assert.equal(expressionChoiceError(parseStructuredExpression('azurerm_network_interface.nic.id'), googleBoard, limit), 'Choose a Project from this architecture.');
 assert.equal(expressionChoiceError(parseStructuredExpression('google_project.somewhere.project_id'), googleBoard, limit), undefined);
 assert.equal(formatStructuredExpression(applyLockedAttribute(parseStructuredExpression('google_project.proj.id'), limit)), 'google_project.proj.project_id');
 assert.equal(formatStructuredExpression(applyLockedAttribute(parseStructuredExpression('"app-${google_project.proj.id}"'), limit)), '"app-${google_project.proj.project_id}"');
 const username = fieldDefinition(owner, { kind: 'setting', name: 'admin_username' });
 const loose = expressionResourceChoices(graph(owner, nic, project), owner, username);
 assert.equal(loose?.constrained, false);
 assert.deepEqual(loose?.choices, []);
 assert.equal(expressionChoiceError(parseStructuredExpression('azurerm_network_interface.nic.id'), graph(owner, nic), loose), undefined);
 assert.equal(expressionResourceChoices(googleBoard, undefined, projectField), undefined);
});
