import { bindingKey } from './fieldBindings.ts';
import type { Architecture, CatalogueEntry, Provider, Resource } from './model.ts';
import type { VariableDefinition } from './variables.ts';

export interface IdentityPattern {
 id:'storage'|'ec2'|'google'; title:string; detail:string; provider:Provider; types:string[];
}
export const patterns:IdentityPattern[]=[
 {id:'storage',title:'Azure · Read storage blobs',provider:'azure',types:['azurerm_user_assigned_identity','azurerm_role_assignment'],detail:'Create a managed identity and grant Storage Blob Data Reader at a scope you supply. Attach it to a workload separately.'},
 {id:'ec2',title:'AWS · EC2 instance profile',provider:'aws',types:['aws_iam_role','aws_iam_instance_profile'],detail:'Create an EC2 trust role and instance profile. No data permissions. Attach the profile to an instance.'},
 {id:'google',title:'Google · Log writer',provider:'gcp',types:['google_service_account','google_project_iam_member'],detail:'Create a service account and add the Logs Writer role to the selected project.'},
];

export function patternResources(pattern:IdentityPattern,entries:CatalogueEntry[],a:Architecture,origin={x:80,y:120}):Architecture {
 const variables:VariableDefinition[]=[];
 let index=1;
 while(a.resources.some(r=>r.name.endsWith('-'+pattern.id+'-'+index))||a.variables?.some(v=>v.name.startsWith(pattern.id+'_'+index+'_'))) index++;
 const input=(name:string,description:string)=>{
  const key=pattern.id+'_'+index+'_'+name;
  variables.push({name:key,id:crypto.randomUUID(),type:'string',description,sensitive:false});
  return 'var.'+key;
 };
 const resources=pattern.types.map((type,i):Resource=>{
  const entry=entries.find(e=>e.type===type&&e.blockKind!=='data');
  if(!entry) throw new Error('Missing provider type '+type);
  const position={x:origin.x+i*270,y:origin.y};
  const name=(i?'access':'worker')+'-'+pattern.id+'-'+index;
  return {id:crypto.randomUUID(),name,terraformName:name.replaceAll('-','_'),kind:'generic',catalogue:entry,provider:pattern.provider,region:'',settings:{},blocks:[],positions:{visual:position,technical:position}};
 });
 const [identity,link]=resources;
 const bind=(name:string,attribute:string)=>{
  link.settings[name]='';
  link.resourceRefs={[bindingKey({kind:'setting',name})]:{refs:[{resourceId:identity.id,attribute}]}};
 };
 if (pattern.id==='storage') {
  identity.settings={resource_group_name:input('group','Existing resource group name'),location:input('location','Azure region for the managed identity')};
  link.settings={role_definition_name:'Storage Blob Data Reader',scope:input('scope','Resource ID of the target container or storage account')};
  bind('principal_id','principal_id');
 } else if (pattern.id==='ec2') {
  identity.settings={assume_role_policy:JSON.stringify({Version:'2012-10-17',Statement:[{Effect:'Allow',Principal:{Service:'ec2.amazonaws.com'},Action:'sts:AssumeRole'}]})};
  bind('role','name');
 } else {
  const project=input('project','Target Google Cloud project ID');
  identity.settings={account_id:identity.name,project};
  link.settings={project,role:'roles/logging.logWriter'};
  bind('member','member');
 }
 return {name:pattern.title,resources,items:[],connections:[],variables};
}

export function federationProblem(settings:Record<string,string>):string|undefined {
 const {issuer,subject}=settings;
 let url:URL;
 try { url=new URL(issuer); } catch { return 'Provide an HTTPS issuer.'; }
 if(url.protocol!=='https:'||url.username||url.password||url.hash||url.search||issuer.includes('*')) return 'Use the exact HTTPS issuer.';
 if(!subject?.trim()||/[?*\s]/.test(subject)) return 'Restrict trust to one exact subject.';
 if(subject.startsWith('system:serviceaccount:')&&!/^system:serviceaccount:[a-z0-9][a-z0-9-]*:[a-z0-9][a-z0-9.-]*$/.test(subject)) return 'Specify the Kubernetes namespace and service account.';
 if(url.hostname==='token.actions.githubusercontent.com'&&!/^repo:[\w.-]+\/[\w.-]+:(ref:refs\/(heads|tags)\/[^:]+|environment:[^:]+)$/.test(subject)) return 'Restrict GitHub trust to a repository and branch, tag or environment.';
 let audience:unknown;
 try{audience=JSON.parse(settings.audience??settings.audiences);}catch{return 'Choose a token exchange audience.';}
 if(!Array.isArray(audience)||audience.length!==1||audience[0]!=='api://AzureADTokenExchange') return 'Verify the token exchange audience. This profile supports Azure public cloud only.';
 return undefined;
}

/** These presets fill an empty trust definition only. Grants remain separate. */
export function azureTrust(resource: Resource, issuer: string, namespace: string, account: string): Record<string,string> | undefined {
 const type=resource.catalogue?.type;
 if (!type || !['azurerm_federated_identity_credential','azuread_application_federated_identity_credential'].includes(type) || resource.hasSource || resource.blockKind==='data') return;
 if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(namespace) || account.length>253 || !account.split('.').every(part=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))) return;
 if (!/^https:\/\/[a-z0-9.-]+(?:\/[-a-z0-9._~:/]*)?$/i.test(issuer)) return;
 const key=type.startsWith('azuread_')?'audiences':'audience';
 if ([key,'issuer','subject'].some(k=>!!resource.settings[k]?.trim() && resource.settings[k]!=='[]')) return;
 const settings={...resource.settings,issuer,subject:'system:serviceaccount:'+namespace+':'+account,[key]:'["api://AzureADTokenExchange"]'};
 return federationProblem(settings) ? undefined : settings;
}

export function googleTrust(resource:Resource,account:string,role:string):Pick<Resource,'settings'|'blocks'>|undefined {
 if (resource.catalogue?.type!=='google_iam_workload_identity_pool_provider'||resource.hasSource||resource.blockKind==='data'||resource.blocks.some(b=>['aws','oidc','saml','x509'].includes(b.type))) return;
 if (resource.settings.attribute_condition||resource.settings.attribute_mapping && resource.settings.attribute_mapping!=='{}') return;
 if (!/^\d{12}$/.test(account)||!/^[\w+=,.@-]{1,64}$/.test(role)) return;
 return {
  settings:{...resource.settings,attribute_mapping:JSON.stringify({'google.subject':'assertion.arn','attribute.aws_role':"assertion.arn.extract('assumed-role/{role_name}/')"}),
   attribute_condition:"assertion.arn.startsWith('arn:aws:sts::"+account+":assumed-role/"+role+"/')"},
  blocks:[...resource.blocks,{id:crypto.randomUUID(),type:'aws',values:{account_id:account},blocks:[]}],
 };
}
