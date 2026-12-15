// Local requirement checks. No init, validation, provider installation or credentials.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { strict as assert } from 'node:assert';
import { generate, importTerraform } from '../src/cloudlab-core/terraform.ts';

const base = mkdtempSync(join(tmpdir(), 'cf-identity-check-'));
const env = Object.fromEntries(Object.entries(process.env).filter(([key])=>! /^(TF_|TOFU_|AWS_|AZURE_|ARM_|GOOGLE_|CLOUDSDK_|CLOUDFORGE_)/i.test(key)));
Object.assign(env,{CHECKPOINT_DISABLE:'1',TF_IN_AUTOMATION:'1',TF_INPUT:'0'});
const lookup = 'data "azuread_service_principal" "existing" {\n display_name = "demo"\n}';
const managed = 'resource "azurerm_user_assigned_identity" "worker" {\n name = "worker"\n}';
const grant = 'resource "azurerm_role_assignment" "read" {\n principal_id = var.object_id\n role_definition_name = "Reader"\n}';
const directory = 'resource "azuread_application_registration" "app" {\n display_name = "demo"\n}\nresource "azuread_service_principal" "app" {\n client_id = azuread_application_registration.app.client_id\n}';
const explicit = 'terraform {\n required_providers {\n azuread = { source = "hashicorp/azuread", version = "= 3.9.0" }\n }\n}';
const cases=[
 ['empty','',[]],
 ['comment','# azuread_application',[]],
 ['managed',managed,['azurerm']],
 ['external',grant,['azurerm']],
 ['managed-grant',managed+'\n'+grant.replace('var.object_id','azurerm_user_assigned_identity.worker.principal_id'),['azurerm']],
 ['lookup',lookup,['azuread']],
 ['registration',directory,['azuread']],
 ['mixed',explicit+'\n'+directory+'\n'+grant.replace('var.object_id','azuread_service_principal.app.object_id'),['azuread','azurerm']],
 ['alias','provider "azuread" {\n alias = "partner"\n tenant_id = var.tenant\n}\n'+lookup.replace(' display_name',' provider = azuread.partner\n display_name'),['azuread']],
 ['child','module "directory" {\n source = "./local"\n}', ['azuread']],
 ['other','resource "aws_iam_role" "worker" {}\nresource "google_service_account" "worker" {}',['aws','google']],
 ['preserve',explicit,['azuread']],
];
try {
 for(const engine of ['terraform','tofu']) {
  for(const [label,hcl,want] of cases) {
   const cwd=join(base,engine,label);
   mkdirSync(cwd,{recursive:true});
   const {project}=importTerraform({'main.tf':hcl},label);
   const {files}=generate(project);
   const run=args=>execFileSync(engine,args,{cwd,env,encoding:'utf8',timeout:30000,windowsHide:true});
   assert.equal(files['versions.tf'].includes('hashicorp/azuread'), want.includes('azuread')&&label!=='child',label);
   if(['mixed','preserve'].includes(label)) assert.match(files['versions.tf'],/= 3\.9\.0/);
   if(label==='mixed') assert.match(files['main.tf'],/azuread_service_principal\.app\.object_id/);
   for(const file of ['main.tf','providers.tf','versions.tf','variables.tf']) if(files[file]) writeFileSync(join(cwd,file),files[file]);
   if(label==='child'){
    mkdirSync(join(cwd,'local'));writeFileSync(join(cwd,'local/main.tf'),lookup);run(['get']);
   }
   const actual=[...new Set(Array.from(run(['providers']).matchAll(/\/hashicorp\/([\w-]+)/g),m=>m[1]))].sort();
   assert.deepEqual(actual,want,engine+' '+label);
   assert.equal(existsSync(join(cwd,'.terraform.lock.hcl')),false);
   assert.equal(existsSync(join(cwd,'.terraform','providers')),false);
  }
  console.log(engine, cases.length, 'generated provider trees passed');
 }
} finally { rmSync(base,{force:true,recursive:true}); }
