import { useState } from 'react';
import type { Resource } from './model.ts';
import { azureTrust, googleTrust } from './identityPatterns.ts';

export function FederationFields({resource,apply}:{resource:Resource;apply:(patch:Pick<Resource,'settings'> & Partial<Pick<Resource,'blocks'>>)=>void}) {
 const [issuer,setIssuer]=useState('');
 const [scope,setScope]=useState('');
 const [name,setName]=useState('');
 if (resource.hasSource||resource.blockKind==='data'||resource.terraformExtras||Object.keys(resource.fieldBindings??{}).length) return null;
 const type=resource.catalogue?.type;
 const google=type==='google_iam_workload_identity_pool_provider';
 const azure=type==='azurerm_federated_identity_credential'||type==='azuread_application_federated_identity_credential';
 if (!google&&!azure) return null;
 const trust=google ? googleTrust(resource,scope,name) : undefined;
 const settings=azure ? azureTrust(resource,issuer,scope,name) : undefined;
 const patch=trust??(settings?{settings}:undefined);
 return <details><summary>{google?'Trust an AWS role':'Trust a Kubernetes service account'}</summary>
  <div className="identity-editor">
   {azure && <label>Cluster issuer URL<input value={issuer} onChange={e=>setIssuer(e.target.value)} placeholder="https://…"/></label>}
   <label>{google?'AWS account ID':'Namespace'}<input value={scope} onChange={e=>setScope(e.target.value)}/></label>
   <label>{google?'Role name':'Service account'}<input value={name} onChange={e=>setName(e.target.value)}/></label>
   <p>{patch ? (trust?.settings.attribute_condition??settings?.subject) : 'Use an empty trust configuration and enter exact values without wildcards.'}</p>
   <p className="faint">{google?'Maps the AWS session ARN to the Google subject.':'Azure public cloud · api://AzureADTokenExchange'} No access grant is added.</p>
   <button type="button" disabled={!patch} onClick={()=>patch&&apply(patch)}>Set trust fields</button>
  </div>
 </details>;
}
