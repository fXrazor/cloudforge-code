import { downloadedCatalogue } from './catalogue.ts';
import { patterns, type IdentityPattern } from './identityPatterns.ts';
import { useEffect, useState } from 'react';
import { identitySources, identityEntries, identityScope, identityCategory, sourceNames, type IdentityChoice, type IdentitySource } from './identityCatalogue.ts';
import type { CatalogueEntry, Provider } from './model.ts';
import { RoleLibrary } from './RoleLibrary.tsx';

export function IdentityLibrary({directory, search, revision, add, onPattern}:{
 onPattern?:(pattern:IdentityPattern, entries:CatalogueEntry[])=>void; directory:boolean; search:string; revision:number; add:(entry:CatalogueEntry,provider:Provider)=>void;
}) {
 const schema=downloadedCatalogue('azuread');
 const [pending,setPending]=useState('');
 const [filter,setFilter] = useState<IdentitySource|'all'>('all');
 const [mode,setMode] = useState('both');
 const [items,setItems] = useState<IdentityChoice[]>([]);
 const [notice,setNotice] = useState('');
 const source = directory ? 'azuread' : filter;
 useEffect(()=>{
  let current=true;
  setItems([]);setNotice('Reading available definitions…');
  const sources = source==='all' ? identitySources : [source];
  void Promise.allSettled(sources.map(identityEntries)).then(results=>{
   if (!current) return;
   setItems(results.flatMap(r=>r.status==='fulfilled'?r.value:[]));
   setNotice(results.some(r=>r.status==='rejected')?'Some provider catalogues could not be loaded.':'');
  });
  return ()=>{current=false;};
 },[source,revision]);
 const term = search.trim().toLowerCase();
 const query = term==='identity' ? '' : term==='rbac' ? 'role' : term;
 const rows = items.filter(({entry,source})=>(mode==='both'||(entry.blockKind??'resource')===mode) &&
  [entry.type,entry.label,identityScope(entry.type),sourceNames[source],identityCategory(entry.type)].join(' ').toLowerCase().includes(query));
 return <div className="identity-library">
  <div className="identity-filters">
   {!directory && <select aria-label="Identity provider" value={filter} onChange={e=>setFilter(e.target.value as typeof filter)}>
    <option value="all">All providers</option>{identitySources.map(s=><option key={s} value={s}>{sourceNames[s]}</option>)}
   </select>}
   <select aria-label="Ownership" value={mode} onChange={e=>setMode(e.target.value)}>
    <option value="both">Managed and existing</option><option value="resource">New managed resource</option><option value="data">Existing reference</option>
   </select>
  </div>
  {onPattern && !directory && mode!=='data' && !notice && <details className="lab-category">
   <summary>Workload patterns</summary>
   <div className="res-list">{patterns.filter(p=>(source==='all'||p.provider===source) && p.types.every(t=>items.some(i=>i.entry.type===t && i.entry.blockKind!=='data'))).map(p=>
    <div key={p.id}>
     <button className="res-pick" aria-expanded={pending===p.id} onClick={()=>setPending(pending===p.id?'':p.id)}>{p.title}</button>
     {pending===p.id && <div className="identity-editor lib-note"><p>{p.detail}</p><p className="faint">{p.types.join(' · ')}</p>
      <button type="button" onClick={()=>{onPattern(p,items.map(i=>i.entry));setPending('');}}>Add {p.types.length} resources</button></div>}
    </div>)}</div></details>}
  {!directory && <RoleLibrary provider={source==='all'||source==='azuread'?undefined:source==='azure'?'azure':source} search={query}/>}
  {schema && (source==='azuread'||source==='all') && <details className="lab-category"><summary>Entra ID · v{schema.version}</summary>
    <div className="lib-note"><p>hashicorp/azuread · Directory scope</p><p>{schema.configurationFields?.length ? 'Supported configuration fields · '+schema.configurationFields.join(', ') : 'Review provider settings in source.'}</p>
    <p>Select an existing configuration in the resource’s provider settings. Keep credentials outside the architecture.</p></div></details>}
  {notice && <p role="status" className="lib-note">{notice}</p>}
  {!notice && (source==='all'||source==='azuread') && !items.some(i=>i.source==='azuread') &&
   <p className="lib-note">For directory objects, open Provider Library and import or extract the Microsoft Entra ID (hashicorp/azuread) schema. Managed identities use AzureRM.</p>}
  {!notice && !rows.length && <p className="lib-note">No matching definitions in this selection.</p>}
  {[...new Set(rows.map(i=>identityCategory(i.entry.type)))].map(group=><details key={group} className="lab-category" open>
    <summary>{group}</summary>
    <div className="res-list">{rows.filter(i=>identityCategory(i.entry.type)===group).map(({source,provider,entry})=>
     <button key={source+entry.type+entry.blockKind} className="res-pick" title={entry.type+' · '+entry.providerSource+' '+entry.providerVersion} onClick={()=>add(entry,provider)}>
      <img src={'./assets/'+entry.icon} alt=""/><span className="res-text"><span className="res-name">{entry.label}</span>
      <span className="res-type">{entry.blockKind==='data'?'Lookup':'Create'} · {sourceNames[source]} · {identityScope(entry.type)}</span></span>
     </button>)}</div></details>)}
 </div>;
}
