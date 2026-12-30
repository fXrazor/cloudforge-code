import { Loading } from './Loading.tsx';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type Dispatch } from 'react';
import { type Action, type Resource, type Architecture } from './model.ts';
import { applyTerraformDraft, resourceSourceFile, terraformCode } from './terraformProjection.ts';
import { CodeEditor, EditorAppearance, type RevealCode } from './CodeEditor.tsx';
import { defaultEditor, type EditorPreferences } from './editor-appearance.ts';
import { CircleHelp, Code2, FileCode2, Palette, Save } from 'lucide-react';
import type { HostFormSchema } from './liveSchema.ts';
import { buildResourceDraft, type ResourceDraft, type SchemaPreview } from './resourceDraft.ts';
import { hasTerraformExtras } from './additionalTerraform.ts';
import { changedLines, codeBefore, type AgentEdit } from './liveChanges.ts';
import { reviewedCodeIsCurrent } from './codeReview.ts';
import { catalogRevision, subscribeCatalog } from './cloudlab-core/catalog/index.ts';

const EDITING_HELP = 'Valid edits show on the canvas as you type. Ctrl+S applies, Ctrl+Shift+R discards. Tab indents; press Ctrl+M first to let Tab leave the editor.';
type Draft = { base:string; text:string; error:string };

export function CodePanel({ resource, architecture, dispatch, hidden, compact=false, hasSource, onOpenSource, onSaveFile, liveSchema, schemaPreview, onRequestSchemaPreview, reveal, onAutoApply, agentEdits }: {
 resource?:Resource; architecture:Architecture; dispatch:Dispatch<Action>; hidden:boolean; compact?:boolean;
 hasSource?: boolean; onOpenSource?: () => void; onSaveFile?: (fileName: string) => void;
 /** Live provider schema of the selected resource; enables the Rust schema check. */
 liveSchema?: HostFormSchema; schemaPreview?: SchemaPreview | null; onRequestSchemaPreview?: (resourceId: string, draft: ResourceDraft) => void;
 /** What agents changed: their lines are marked in the code of a block. */
 agentEdits?: readonly AgentEdit[];
 reveal?: RevealCode; onAutoApply?: (architecture: Architecture, fileName: string, resourceId?: string) => void;
}) {
 const fileLabel = resource ? resourceSourceFile(resource) + (resource.sourceLine ? ':' + resource.sourceLine : '') : 'main.tf';
 const targetFileName = resource ? resourceSourceFile(resource) : 'main.tf';
 const catalogueRevision=useSyncExternalStore(subscribeCatalog,catalogRevision);
 const liveSchemas=useMemo(() => liveSchema ? { [liveSchema.typeName]: liveSchema } : undefined,[liveSchema]);
 const source=useMemo(() => hidden ? '' : terraformCode(architecture,resource?.id,undefined,liveSchemas),[hidden,architecture,resource?.id,catalogueRevision,liveSchemas]);
 const draftId=resource ? 'resource:' + resource.id : 'architecture';
 const [drafts,setDrafts]=useState<Record<string,Draft>>({});
 const [review,setReview]=useState<{ draftId: string; base: string; text: string; resources: Resource[]; architecture: Architecture }>();
 const [appearance,setAppearance]=useState(false);
 const [settings,setSettings]=useState<{editor?:Partial<EditorPreferences>}>({editor:defaultEditor});
 const additional = hasTerraformExtras(resource?.terraformExtras);
 const draft=useMemo(() => !hidden && resource && liveSchema && onRequestSchemaPreview && !additional ? buildResourceDraft(architecture,resource.id,liveSchema) : undefined,[hidden,architecture,resource,liveSchema,onRequestSchemaPreview,additional]);
 const lastRequest=useRef('');
 useEffect(() => {
  if (hidden || !draft || !resource || !onRequestSchemaPreview) { return; }
  const key=resource.id+'|'+JSON.stringify([draft,liveSchema?.selection]);
  if (key===lastRequest.current) { return; }
  // Debounced so typing in the form does not send one render per keystroke.
  const timer=setTimeout(() => { lastRequest.current=key; onRequestSchemaPreview(resource.id,draft); },400);
  return () => clearTimeout(timer);
 },[hidden,draft,resource,onRequestSchemaPreview,liveSchema?.selection]);
 // A completed draft must follow later form edits, native Undo and refreshed HCL.
 const savedDraft=drafts[draftId];
 const record=savedDraft && savedDraft.text !== savedDraft.base ? savedDraft : undefined;
 const text=record?.text ?? source;
 const stale=!hidden && !!record && record.base !== source;
 const dirty=!!record && text !== record.base;
 function reload() { setReview(undefined); setDrafts(values=>{const next={...values};delete next[draftId];return next;}); }
 function apply(fromSave = false) {
  if(stale) { setDrafts(values=>({...values,[draftId]:{base:record!.base,text,error:'The form changed. Reload before applying code edits.'}})); return; }
  try {
   if (!dirty) { return; }
   const resources=applyTerraformDraft(architecture,text,resource?.id,resource?{allowAdditional:true,schema:liveSchema}:undefined);
   if (resources.some(resource=>hasTerraformExtras(resource.terraformExtras)) || additional) { setReview({draftId,base:source,text,resources,architecture}); return; }
   dispatch({type:'applyResourceCode',resources});
   if (!fromSave) { onAutoApply?.({...architecture,resources:architecture.resources.map(item=>resources.find(next=>next.id===item.id)??item)},targetFileName,resource?.id); }
   reload();
   return true;
  } catch(error) {setDrafts(values=>({...values,[draftId]:{base:record?.base??source,text,error:error instanceof Error?error.message:'Correct the Terraform syntax.'}}));}
 }
 useEffect(() => {
  if (hidden || !dirty) { return; }
  const flush = (event: Event) => { if (!apply(true)) { event.preventDefault(); } };
  document.addEventListener('cloudforge-before-save', flush);
  return () => document.removeEventListener('cloudforge-before-save', flush);
 });
 function applyAutomatically() {
  if (!dirty || stale || additional) { return; }
  try {
   const resources=applyTerraformDraft(architecture,text,resource?.id,resource?{allowAdditional:true,schema:liveSchema}:undefined);
   if (resources.some(item=>hasTerraformExtras(item.terraformExtras))) {
    setDrafts(values=>({...values,[draftId]:{base:record?.base??source,text,error:'Additional Terraform needs review before it can update the canvas automatically.'}}));
    return;
   }
   const nextArchitecture={...architecture,resources:architecture.resources.map(item=>resources.find(next=>next.id===item.id)??item)};
   dispatch({type:'applyResourceCode',resources});
   reload();
   onAutoApply?.(nextArchitecture,targetFileName,resource?.id);
  } catch(error) {
   setDrafts(values=>({...values,[draftId]:{base:record?.base??source,text,error:error instanceof Error?error.message:'Correct the Terraform syntax.'}}));
  }
 }
 useEffect(() => {
  if (hidden || !dirty || stale || additional) { return; }
  const timer=window.setTimeout(applyAutomatically,700);
  return () => window.clearTimeout(timer);
 },[hidden,dirty,stale,additional,text,source,architecture,resource?.id,liveSchema,onAutoApply]);
 const old=useMemo(() => hidden || !agentEdits?.length ? undefined : codeBefore(agentEdits,architecture,resource?.id,liveSchemas),[hidden,agentEdits,architecture,resource?.id,liveSchemas]);
 // Only while the text is what the agent left: later lines are the person's own.
 const changedByAgent=!!old && text === source && old.after === source && old.code !== source;
 const marked=useMemo(() => changedByAgent ? changedLines(old!.code,source) : [],[changedByAgent,old,source]);
 const actions = <div className="resource-code-actions">
   {dirty&&<><span className="shell-count">Waiting for valid code</span><button onClick={reload}>Discard</button>{(!!record?.error||additional)&&<button disabled={stale} onClick={()=>apply()}>{record?.error||additional?'Review':'Apply'}</button>}</>}
   {hasSource && onOpenSource && <button type="button" className="quiet-button" title={'Open ' + fileLabel + ' in editor'} onClick={onOpenSource}><FileCode2 size={13} /><span>Open</span></button>}
   {onSaveFile && <button type="button" className="quiet-button" disabled={dirty} title={dirty?'Apply the code draft before saving':'Save changes to ' + targetFileName + ' in project'} onClick={() => onSaveFile(targetFileName)}><Save size={13} /><span>Save</span></button>}
  </div>;
 const tools = <span className="editor-tools">
   <button type="button" className="btn small" aria-label="Editor appearance" title="Editor colours and text size" aria-expanded={appearance} onClick={() => setAppearance(value => !value)}><Palette size={14}/></button>
   <button type="button" className="btn small" aria-label={EDITING_HELP} title={EDITING_HELP}><CircleHelp size={14}/></button>
  </span>;
 return <section className={'code-panel'+(compact?' code-panel-focused':'')} hidden={hidden} aria-label="Resource code editor">
  <div className="code-content">
   {compact?<div className="workspace-pane-heading"><Code2 size={17}/><div><h3>Terraform</h3><p>{fileLabel}</p></div></div>:<div className="resource-code-head"><p className="resource-code-caption" title={fileLabel + ' · ' + (resource ? 'Selected resource' : 'Whole architecture')}>{fileLabel}</p>{actions}</div>}
   {compact && actions}
   {appearance && <div className="resource-editor-appearance"><EditorAppearance settings={settings} setSettings={setSettings}/></div>}
   {review?.draftId === draftId && <section className="terraform-review" aria-label="Review resource Terraform changes"><h3>Review Terraform changes</h3><p>This updates the same resource draft. Saving still uses the existing guarded file review.</p><details><summary>Before</summary><pre>{review.base}</pre></details><details open><summary>After</summary><pre>{review.text}</pre></details><p className="field-help">Additional Terraform has not been validated by the provider. No engine or cloud operation has run.</p><div><button type="button" onClick={()=>setReview(undefined)}>Back to editing</button><button type="button" disabled={!reviewedCodeIsCurrent(review, source, text)} onClick={()=>{const nextArchitecture={...review.architecture,resources:review.architecture.resources.map(item=>review.resources.find(next=>next.id===item.id)??item)};dispatch({type:'applyResourceCode',resources:review.resources});onAutoApply?.(nextArchitecture,targetFileName,resource?.id);reload();}}>Apply reviewed changes</button></div></section>}
   {changedByAgent && <details className="agent-code-note"><summary>{marked.length ? `${old.agent} changed the marked lines` : `${old.agent} removed lines`}. Show what it was</summary><pre><code>{old.code}</code></pre></details>}
   {!hidden && review?.draftId !== draftId && <CodeEditor tools={tools} marked={marked} value={text} label={resource ? 'Resource Terraform code' : 'Architecture Terraform code'} language="hcl" settings={settings} reveal={reveal} onApply={apply} onDiscard={reload} onChange={value=>setDrafts(values=>({...values,[draftId]:{base:record?.base??source,text:value,error:''}}))}/>}
   {additional && <p className="schema-check">This block has Terraform the form cannot show. It is kept as written, and you review it before it is saved.</p>}
   {draft && <SchemaCheck preview={schemaPreview} />}
   {stale&&<p className="code-message" role="status">The form changed. <button onClick={reload}>Reload draft</button> before applying code edits.</p>}
   {record?.error&&<p className="code-message" role="alert">{record.error}</p>}
  </div>
 </section>;
}

/** Result of rendering the resource against its pinned provider schema in the Rust service. */
function SchemaCheck({ preview }: { readonly preview: SchemaPreview | null | undefined }) {
 if (preview === undefined) { return <Loading className="schema-check">Checking against the provider schema…</Loading>; }
 if (preview === null) { return <p className="schema-check">Provider schema check is not available for this resource.</p>; }
 const errors=preview.diagnostics.filter(item=>item.severity==='error');
 const warnings=preview.diagnostics.filter(item=>item.severity==='warning');
 const version=preview.providerVersion ? ' ' + preview.providerVersion : '';
 const headline=errors.length ? `${errors.length} schema ${errors.length===1?'error':'errors'}` : warnings.length ? `${warnings.length} schema ${warnings.length===1?'warning':'warnings'}` : 'Matches the provider schema';
 return <div className={'schema-check'+(errors.length?' has-errors':warnings.length?' has-warnings':' is-clean')} role="status">
  <strong>{headline}</strong><span> · checked against provider{version}</span>
  {preview.diagnostics.length>0 && <ul>{preview.diagnostics.slice(0,20).map((item,index)=><li key={index} className={item.severity}><code>{item.path||'resource'}</code> {item.message}</li>)}</ul>}
  <details><summary>Terraform rendered from the provider schema</summary><pre><code>{preview.hcl}</code></pre></details>
 </div>;
}
