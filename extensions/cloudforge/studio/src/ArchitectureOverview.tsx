import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Maximize2, X } from 'lucide-react';
import type { Architecture } from './model.ts';
import { resourceDefinition } from './fixture.ts';
import { catalogueEstimate } from './resourceIdentity.ts';
import { fieldExpression, fieldDefinition } from './fieldBindings.ts';
import { isSensitiveProperty } from './variables.ts';
import { CodeEditor } from './CodeEditor.tsx';
import { defaultEditor } from './editor-appearance.ts';

const editorSettings = { editor: defaultEditor };

const pageSize = 50;

/** Values longer than this (queries, policies, scripts) show two lines and open in full on demand. */
export function isLongSummaryValue(value: string): boolean {
 return value.length > 80 || value.includes('\n');
}

type OpenValue = { readonly resourceId: string; readonly resourceName: string; readonly name: string; readonly value: string; readonly editable: boolean };

/** The full value of one field: editable when it is a plain value, read-only when it is an expression or reference. */
function ValueDialog({ open, onSave, onClose, onConfigure }: { open: OpenValue; onSave: (value: string) => void; onClose: () => void; onConfigure: () => void }) {
 const dialog = useRef<HTMLDialogElement>(null);
 const [draft, setDraft] = useState(open.value);
 useEffect(() => {
  const element = dialog.current;
  const previous = document.activeElement as HTMLElement | null;
  if (element && !element.open) {
   element.showModal();
  }
  return () => {
   if (element?.open) {
    element.close();
   }
   previous?.focus();
  };
 }, []);
 const changed = draft !== open.value;
 const language = /^\s*[[{]/.test(open.value) ? 'json' : 'plaintext';
 const apply = () => { if (open.editable && draft !== open.value) { onSave(draft); } };
 return <dialog ref={dialog} className="draft-save-dialog value-dialog" aria-labelledby="value-dialog-title" onCancel={event => { event.preventDefault(); onClose(); }}>
  <header className="value-dialog-header"><h2 id="value-dialog-title"><span>{open.name}</span><span className="muted">{open.resourceName}</span></h2><button type="button" className="quiet-button" aria-label="Close" onClick={onClose}><X size={15} /></button></header>
  <div className="value-dialog-editor"><CodeEditor value={draft} onChange={setDraft} settings={editorSettings} label={open.name + ' of ' + open.resourceName} language={language} readOnly={!open.editable} onApply={apply} onDiscard={() => setDraft(open.value)} /></div>
  <footer className="value-dialog-footer">
   <span className="muted">{open.editable ? 'Apply changes the canvas (undo works); save the architecture to write it to Terraform.' : 'This value is an expression or reference. Change it in the resource form.'}</span>
   <button type="button" className="quiet-button" onClick={onConfigure}>Open in form</button>
   {open.editable && <button type="button" className="primary-button" disabled={!changed} onClick={apply}>Apply</button>}
  </footer>
 </dialog>;
}

/** CloudLab Forge overview markup adapted to the shared Studio architecture model. */
export function ArchitectureOverview({ architecture, onSelect, onUpdateSetting, costByAddress }: { architecture: Architecture; onSelect: (id: string) => void; onUpdateSetting?: (id: string, name: string, value: string) => void; costByAddress?: ReadonlyMap<string, string> }) {
 const [query, setQuery] = useState('');
 const [openValue, setOpenValue] = useState<OpenValue | undefined>();
 const [limit, setLimit] = useState(pageSize);
 const needle = query.trim().toLowerCase();
 const resourceNameById = useMemo(
  () => new Map(architecture.resources.map(item => [item.id, item.name])),
  [architecture.resources]
 );
 const frameTextByMemberId = useMemo(() => {
  const map = new Map<string, string>();
  for (const item of architecture.items) {
   for (const memberId of item.members) {
    if (!map.has(memberId)) {
     map.set(memberId, item.text);
    }
   }
  }
  return map;
 }, [architecture.items]);
 const resources = useMemo(
  () => needle
   ? architecture.resources.filter(resource => (resource.name + ' ' + resourceDefinition(resource).label).toLowerCase().includes(needle))
   : architecture.resources,
  [architecture.resources, needle]
 );
 return <div className="architecture-overview">
  <div className="overview-heading"><div><h2>Architecture</h2><span className="muted">Select a resource to configure it</span></div><span className="shell-count">{architecture.resources.length}</span></div>
  <label className="overview-search"><input aria-label="Find a resource in this architecture" placeholder="Find in architecture…" value={query} onChange={event => { setQuery(event.target.value); setLimit(pageSize); }} /></label>
  {!resources.length && <p className="overview-empty">No matching resources.</p>}
  {resources.slice(0, limit).map(resource => {
   const definition = resourceDefinition(resource);
   const estimate = catalogueEstimate(costByAddress, resource);
   const parent = (resource.parentId ? resourceNameById.get(resource.parentId) : undefined) ?? frameTextByMemberId.get(resource.id);
   const fields: [string, string, boolean][] = [['Name', fieldExpression(resource,{kind:'name'},architecture.variables,architecture)??resource.name, false], ['Region', fieldExpression(resource,{kind:'region'},architecture.variables,architecture)??resource.region, false], ...Object.entries(resource.settings).map(([name,value]):[string,string,boolean]=>{const expression=fieldExpression(resource,{kind:'setting',name},architecture.variables,architecture);return [name,expression??value,expression===undefined&&!!onUpdateSetting];})];
   const rows = fields.slice(0,6);
   return <article className="resource-summary" key={resource.id}>
    <button type="button" className="summary-heading" aria-label={'Configure ' + resource.name + (estimate ? ', catalogue estimate ' + estimate : '')} onClick={() => onSelect(resource.id)}>
     <img src={'./assets/' + definition.icon} alt="" /><span className="grow"><strong>{resource.name || 'Unnamed resource'}</strong><span className="summary-type">{definition.label}</span></span>{estimate && <span className="summary-cost" title="Estimated from catalogue prices. This is not a bill.">{estimate}</span>}<ChevronRight size={13} />
    </button>
    <dl>{rows.map(([name,value,editable]) => {
     const sensitive = isSensitiveProperty(name,fieldDefinition(resource,{kind:'setting',name})?.sensitive);
     const long = !sensitive && isLongSummaryValue(value);
     return <div className="summary-row" key={name}><dt>{name}</dt><dd className={[value.startsWith('var.')?'summary-variable':'', long?'summary-long':''].filter(Boolean).join(' ')||undefined}>
      {sensitive ? 'Sensitive value' : long ? <><span className="summary-clamp">{value}</span><button type="button" className="summary-open" title={(editable ? 'View and edit the full ' : 'View the full ') + name} onClick={() => setOpenValue({ resourceId: resource.id, resourceName: resource.name, name, value, editable })}><Maximize2 size={11} aria-hidden="true" />{editable ? 'View / edit' : 'View'}</button></> : value}
     </dd></div>;
    })}</dl>
    {parent && <div className="summary-parent"><span>Inside</span><span>{parent}</span></div>}
   </article>;
  })}
  {resources.length > limit && <button type="button" className="quiet-button" onClick={() => setLimit(current => current + pageSize)}>Show more ({limit} of {resources.length})</button>}
  {openValue && <ValueDialog key={openValue.resourceId + ':' + openValue.name} open={openValue} onClose={() => setOpenValue(undefined)} onConfigure={() => { setOpenValue(undefined); onSelect(openValue.resourceId); }} onSave={value => { onUpdateSetting?.(openValue.resourceId, openValue.name, value); setOpenValue(undefined); }} />}
 </div>;
}
