import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Maximize2, X } from 'lucide-react';
import type { Architecture } from './model.ts';
import { resourceDefinition } from './fixture.ts';
import { catalogueEstimate, resourceIdentity } from './resourceIdentity.ts';
import { fieldDefinition, type FieldTarget } from './fieldBindings.ts';
import { summaryValue } from './summaryValue.ts';
import { isSensitiveProperty } from './variables.ts';
import { CodeEditor } from './CodeEditor.tsx';
import { defaultEditor } from './editor-appearance.ts';
import { nameExpression, resourceTitle } from './resourceNaming.ts';

const editorSettings = { editor: defaultEditor };

const pageSize = 50;

/** Values longer than this (queries, policies, scripts) show two lines and open in full on demand. */
export function isLongSummaryValue(value: string): boolean {
 return value.length > 80 || value.includes('\n');
}

type OpenValue = { readonly resourceId: string; readonly resourceName: string; readonly name: string; readonly value: string; readonly editable: boolean };

/** The full value of one field: editable when it is a plain value, read-only when it is an expression or reference. */
/** [text, editable, expression] for a summary row. */
const pick = ([text, expression]: [string, string | undefined, boolean], editable: boolean): [string, boolean, string | undefined] => [text, editable, expression];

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
  () => new Map(architecture.resources.map(item => [item.id, resourceTitle(item, architecture)])),
  [architecture]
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
   ? architecture.resources.filter(resource => (resourceTitle(resource, architecture) + ' ' + resourceIdentity(resource) + ' ' + resourceDefinition(resource).label).toLowerCase().includes(needle))
   : architecture.resources,
  [architecture, needle]
 );
 return <div className="architecture-overview">
  <div className="overview-heading"><div><h2>Architecture</h2><span className="muted">Select a resource to configure it</span></div><span className="shell-count">{architecture.resources.length}</span></div>
  <label className="overview-search"><input aria-label="Find a resource in this architecture" placeholder="Find in architecture…" value={query} onChange={event => { setQuery(event.target.value); setLimit(pageSize); }} /></label>
  {!resources.length && <p className="overview-empty">No matching resources.</p>}
  {resources.slice(0, limit).map(resource => {
   const definition = resourceDefinition(resource);
   const title = resourceTitle(resource, architecture);
   const estimate = catalogueEstimate(costByAddress, resource);
   const parent = (resource.parentId ? resourceNameById.get(resource.parentId) : undefined) ?? frameTextByMemberId.get(resource.id);
   // A field the files set with an expression shows the value Terraform will use, then the expression.
   const shown = (target: FieldTarget, fallback: string): [string, string | undefined, boolean] => { const known = summaryValue(resource, target, architecture); return known ? [known.resolved ?? known.expression, known.resolved !== undefined ? known.expression : undefined, true] : [fallback, undefined, false]; };
   const fields: [string, string, boolean, string | undefined][] = [...(nameExpression(resource, architecture.variables) ? [['Name', ...pick(shown({kind:'name'}, resource.name), false)] as [string, string, boolean, string | undefined]] : []), ['Region', ...pick(shown({kind:'region'}, resource.region), false)], ...Object.entries(resource.settings).map(([name,value]):[string,string,boolean,string|undefined]=>{const [text,expression,fromCode]=shown({kind:'setting',name},value);return [name,text,!fromCode&&!!onUpdateSetting,expression];})];
   const rows = fields.filter(([, value]) => value !== '').slice(0,6);
   return <article className="resource-summary" key={resource.id}>
    <button type="button" className="summary-heading" aria-label={'Configure ' + title + (estimate ? ', catalogue estimate ' + estimate : '')} onClick={() => onSelect(resource.id)}>
     <img src={'./assets/' + definition.icon} alt="" /><span className="grow"><strong>{title}</strong><span className="summary-type">{definition.label}</span></span>{estimate && <span className="summary-cost" title="Estimated from catalogue prices. This is not a bill.">{estimate}</span>}<ChevronRight size={13} />
    </button>
    <dl>{rows.map(([name,value,editable,expression]) => {
     const sensitive = isSensitiveProperty(name,fieldDefinition(resource,{kind:'setting',name})?.sensitive);
     const long = !sensitive && isLongSummaryValue(value);
     return <div className="summary-row" key={name}><dt>{name}</dt><dd title={expression ? 'Set in Terraform as ' + expression : undefined} className={[value.startsWith('var.')||expression?.includes('var.')?'summary-variable':'', long?'summary-long':''].filter(Boolean).join(' ')||undefined}>
      {sensitive ? 'Sensitive value' : long ? <><span className="summary-clamp">{value}</span><button type="button" className="summary-open" title={(editable ? 'View and edit the full ' : 'View the full ') + name} onClick={() => setOpenValue({ resourceId: resource.id, resourceName: title, name, value, editable })}><Maximize2 size={11} aria-hidden="true" />{editable ? 'View / edit' : 'View'}</button></> : value}{expression && !sensitive && <span className="summary-expression">{expression}</span>}
     </dd></div>;
    })}</dl>
    {parent && <div className="summary-parent"><span>Inside</span><span>{parent}</span></div>}
   </article>;
  })}
  {resources.length > limit && <button type="button" className="quiet-button" onClick={() => setLimit(current => current + pageSize)}>Show more ({limit} of {resources.length})</button>}
  {openValue && <ValueDialog key={openValue.resourceId + ':' + openValue.name} open={openValue} onClose={() => setOpenValue(undefined)} onConfigure={() => { setOpenValue(undefined); onSelect(openValue.resourceId); }} onSave={value => { onUpdateSetting?.(openValue.resourceId, openValue.name, value); setOpenValue(undefined); }} />}
 </div>;
}
