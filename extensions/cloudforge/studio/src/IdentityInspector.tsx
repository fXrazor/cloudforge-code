import { FederationFields } from './FederationFields.tsx';
import { useState, type Dispatch } from 'react';
import { identityCategory, identityScope } from './identityCatalogue.ts';
import { identityFields, identityPort } from './identityPorts.ts';
import { resourceDefinition } from './fixture.ts';
import { eligibleReferenceTargets, fieldDefinition, bindingKey } from './fieldBindings.ts';
import { extraFieldValue } from './additionalTerraform.ts';
import { getDef } from './cloudlab-core/catalog/index.ts';
import type { Action, Architecture, Resource } from './model.ts';
import type { LiveSchemaMap } from './liveSchema.ts';
import { resourceTitle } from './resourceNaming.ts';

export function IdentityInspector({resource,architecture,dispatch,schemas}:{resource:Resource;architecture:Architecture;dispatch:Dispatch<Action>;schemas?:LiveSchemaMap}) {
 const [pending,setPending]=useState('');
 const type=resourceDefinition(resource).type;
 const directory=type.startsWith('azuread_');
 const fields=identityFields(type).filter(name=>!['email','service_account'].includes(name));
 const blockType=type.startsWith('azurerm_')?'identity':type==='google_compute_instance'?'service_account':'';
 const supportsBlock=blockType && getDef(type)?.attributes.some(attr=>attr.name===blockType&&attr.type==='block');
 if(!identityCategory(type)&&!fields.length&&!supportsBlock) return null;
 // A role assignment is only its fields, so there is no section left when all of them are written in Terraform.
 if(type.endsWith('_role_assignment')&&fields.length&&fields.every(name=>extraFieldValue(resource,{kind:'setting',name})!==undefined)) return null;
 const linked=resource.blocks.find(b=>b.type===blockType);
 const isAzure=blockType==='identity';
 const blockField=isAzure?'identity_ids':'email';
 const sourceType=isAzure?'azurerm_user_assigned_identity':'google_service_account';
 const target=architecture.resources.find(r=>r.id===pending && resourceDefinition(r).type===sourceType);
 const attach=()=>{
  if(!target||linked) return;
  const id=crypto.randomUUID();
  const key=bindingKey({kind:'block',blockId:id,name:blockField});
  const values:Record<string,string>=isAzure?{type:'UserAssigned',identity_ids:''}:{email:'',scopes:'["https://www.googleapis.com/auth/cloud-platform"]'};
  const block={id,type:blockType,values,blocks:[]};
  const next={...resource,blocks:[...resource.blocks,block],resourceRefs:{...resource.resourceRefs,[key]:{refs:[{resourceId:target.id,attribute:isAzure?'id':'email'}]}}};
  dispatch({type:'applyContent',label:'Attach workload identity',architecture:{...architecture,resources:architecture.resources.map(r=>r.id===resource.id?next:r)}});
  setPending('');
 };
 return <details className="form-section" open={!!identityCategory(type)}>
  <summary>{identityCategory(type)??'Workload identity'}</summary>
  <div className="form-section-body identity-editor">
   <p className="faint">{resource.meta?.provider || type.split('_')[0]} · {directory?'Microsoft Graph':identityScope(type)}</p>
   {directory&&!schemas?.[(resource.blockKind==='data'?'data.':'')+type] && <p role="status">A matching project lock and imported schema are required for verified directory fields. Review the source in Code.</p>}
   <FederationFields resource={resource} apply={patch=>dispatch({type:'update',id:resource.id,patch})}/>
   {resource.blockKind!=='data' && fields.map(name=>{
    const field={kind:'setting' as const,name};
    const def=fieldDefinition(resource,field,schemas);
    if(!def) return null;
    const candidates=eligibleReferenceTargets(architecture,resource,def,schemas);
    const current=resource.resourceRefs?.[bindingKey(field)]?.refs[0];
    if(!candidates.length&&!current) return null;
    // Written in Terraform: the field below shows it. "Use field value" here read as if nothing was chosen.
    if(!current&&extraFieldValue(resource,field)!==undefined) return null;
    return <label key={name}>{identityPort(type,name)?.relation} · {name.replaceAll('_',' ')}
     <select value={current?.resourceId??''} onChange={event=>{
      const ref=candidates.find(c=>c.resource.id===event.target.value);
      dispatch({type:'bindResourceRef',id:resource.id,target:field,refs:ref?[{resourceId:ref.resource.id,attribute:ref.attribute}]:undefined});
     }}>
      <option value="">Use field value</option>
      {candidates.map(c=><option key={c.resource.id} value={c.resource.id} disabled={!!c.inUseBy}>{c.expression}</option>)}
     </select>
    </label>;
   })}
   {resource.blockKind!=='data' && supportsBlock && !linked && <>
    <label>Attach {isAzure?'managed identity':'service account'}
     <select value={pending} onChange={event=>setPending(event.target.value)}>
      <option value="">Choose an identity</option>
      {architecture.resources.filter(r=>resourceDefinition(r).type===sourceType).map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
     </select>
    </label>
    {target&&<><p>{isAzure?'Uses the managed identity resource ID.':'Uses cloud-platform scope. IAM permissions still apply.'} No permission is granted.</p>
     <button type="button" onClick={attach}>Attach to {resourceTitle(resource, architecture)}</button></>}
   </>}
   {linked&&<p>Edit the existing {blockType.replaceAll('_',' ')} block below.</p>}
  </div>
 </details>;
}
