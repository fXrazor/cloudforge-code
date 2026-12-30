import type { IdentityPattern } from './identityPatterns.ts';
import { IdentityLibrary } from './IdentityLibrary.tsx';
import { ShapeLibrary } from './ShapeLibrary.tsx';
import { IconLibrary } from './IconLibrary.tsx';
import { libraryIconPath, loadIconLibrary, searchIconStrip, type IconLibraryIndex } from './iconLibrary.ts';
import type { ShapeId } from './shapes.ts';
import { Fragment, memo, useEffect, useMemo, useState, useRef, useSyncExternalStore, type ReactNode } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import type { Architecture, Provider, ResourceKind, BoardItem, CatalogueEntry } from './model.ts';
import { listedRegion } from './regionMatch.ts';
import { defaultRegionFor, resourceDefinition } from './fixture.ts';
import { resolveProviderRegions } from './serviceAdapter.ts';
import type { HostCloudRegionsPayload } from './webviewBridge.ts';
import { retiredMessage } from './providerRules.ts';
import { ProviderMark } from './ProviderMark.tsx';
import { ProviderVersionPicker } from './ProviderVersionPicker.tsx';
import type { LiveSchemaMap } from './liveSchema.ts';
import { catalogueReady, loadCatalogue, groupServices, technologySections, downloadedCatalogue, paletteEntries, paletteSchemaChoices, serviceTypesSnapshot, subscribeServiceTypes, type CatalogueSnapshot } from './catalogue.ts';
import { frameScopeIcons } from './frameScope.ts';
import { policyTemplates, type PolicyTemplate } from './policyTemplates.ts';
import { CloudDownload, LoaderCircle, ExternalLink, Box, Cpu, Network, Database, HardDrive, Activity, PanelLeftClose, Square, Type, Shapes, Package, ChevronDown, ChevronLeft, Search, History, Star, Shield, Zap, Wrench, Brain, BarChart3, StickyNote, Component as ComponentIcon, MapPin, Images } from 'lucide-react';
import { DiagramResults, DiagramTiles } from './DiagramLibrary.tsx';
import { findDiagrams } from './diagramTemplates.ts';

const providers: readonly Provider[] = ['azure', 'aws', 'gcp'];
const providerNames = { azure: 'Microsoft Azure', aws: 'Amazon Web Services', gcp: 'Google Cloud' };

const icons: Record<string, typeof Box> = { Compute: Cpu, Network, Storage:HardDrive, Database, Monitoring:Activity, 'Security & Identity':Shield, Integration:Zap, Management:Wrench, 'AI & ML':Brain, Analytics:BarChart3, Other:Box };

import { useModuleMatches, type ModuleRequest } from './ModuleImport.tsx';

export const ResourceCatalogue = memo(function ResourceCatalogue({ architecture, onAdd, search, onSearch, onImportModule, visible, onClose, onDesignAdd, resizeHandle, onAddCatalogue, onTemplate, onOpenTemplates, onImportCloud, componentPanel, onComponentsOpen, onReady, onPatterns, onDiagrams, onLanes, onDrawing, shapesOpen, onShapesOpen, onShapesBack, onShapesClose, tab: controlledTab, onTabChange, liveSchemas, onAddPolicy, choice, setChoice, onDiscover, onIdentityDiscovery, onBrowseIdentities, onPattern, onChooseSubscription, selectedProvider, onDefaultRegion, cloudRegions, onPaletteVersion, onUpgradeProvider, onOpenProviderLibrary }: {
 onAddPolicy?: (template: PolicyTemplate) => void;
 /** The components panel, when it is open in place of the resources. */
 componentPanel?: ReactNode; onComponentsOpen: () => void;
 onReady: (id: string) => void; onPatterns: () => void; onDiagrams: () => void; onLanes: (direction: 'rows' | 'columns') => void; onDrawing: (text: string) => string | undefined | Promise<string | undefined>; shapesOpen: boolean; onShapesOpen: () => void; onShapesBack: () => void; onShapesClose: () => void;
 architecture: Architecture; onAdd: (kind: ResourceKind, provider: Provider) => void;
 search: string; onSearch: (value: string) => void; onImportModule: (request: ModuleRequest) => void; visible: boolean; onClose: () => void;
 onDesignAdd: (kind: BoardItem['kind'],caption?:string, shape?:ShapeId, icon?: string) => void; resizeHandle: ReactNode;
 onAddCatalogue: (entry: CatalogueEntry, provider: Provider) => void;
 onTemplate: (kind: 'network' | 'platform' | 'workflow') => void;
 /** Opens the Template Library, where templates live (hosted only). */
 onOpenTemplates?: () => void;
 /** Brings what already exists in the linked account into this design. */
 onImportCloud?: () => void;
 tab?: 'resources' | 'templates'; onTabChange?: (tab: 'resources' | 'templates') => void;
 liveSchemas?: LiveSchemaMap;
 /** Provider of the canvas selection: the palette follows it so related types are one click away. */
 selectedProvider?: Provider;
 onDiscover?: (provider: Provider) => void;
 onPattern?: (pattern: IdentityPattern, entries: CatalogueEntry[]) => void;
 onBrowseIdentities?: () => void;
 onIdentityDiscovery?: () => void;
 onChooseSubscription?: () => void;
 choice?: Provider;
 setChoice: (provider?: Provider) => void;
 onDefaultRegion?: (provider: Provider, region: string) => void;
 /** Palette schema version picker (desktop app only): null newest download, 'bundled', or a downloaded version. */
 onPaletteVersion?: (provider: Provider, version: string | null) => void;
 onUpgradeProvider?: () => void;
 onOpenProviderLibrary?: () => void;
 /** Live per-provider region lists from the host; merged over fallbacks for the default-region select. */
 cloudRegions?: Readonly<Partial<Record<'azure' | 'aws' | 'google', HostCloudRegionsPayload>>>;
}) {
 const [collection, setCollection] = useState<''|'identity'|'azuread'>('');
 const shapesButton = useRef<HTMLButtonElement>(null);
 const iconsButton = useRef<HTMLButtonElement>(null);
 const [iconsOpen, setIconsOpen] = useState(false);
 const serviceTypesVersion = useSyncExternalStore(subscribeServiceTypes, serviceTypesSnapshot);
 const downloaded = useMemo(() => providers.filter(key => downloadedCatalogue(key)), [serviceTypesVersion]);
 const offline = providers.filter(key => !downloaded.includes(key));
 const previousSelection = useRef(selectedProvider);
 const projectProvider = architecture.resources[0]?.provider;
 const provider = choice ?? selectedProvider ?? projectProvider ?? downloaded[0] ?? 'azure';
 const installed = downloadedCatalogue(provider);
 const providerOption = (key: Provider) => <option key={key} value={key}>{providerNames[key]}</option>;
 const [localTab, setLocalTab] = useState<'resources' | 'templates'>('resources');
 const tab = controlledTab ?? localTab;
 const setTab = (next: string) => {
  const value = next === 'templates' ? 'templates' : 'resources';
  setLocalTab(value);
  onTabChange?.(value);
 };
 const [snapshot,setSnapshot] = useState<CatalogueSnapshot | undefined>(() => catalogueReady(provider));
 const [shownProvider, setShownProvider] = useState(provider);
 const [failure,setFailure] = useState('');
 if (provider !== shownProvider) {
  setShownProvider(provider);
  setSnapshot(catalogueReady(provider));
  setFailure('');
 }
 const [serviceKey,setServiceKey] = useState('');
 const [favourites,setFavourites] = useState<string[]>([]);
 const [recent,setRecent] = useState<string[]>([]);
 const [limit,setLimit] = useState(80);
 const [iconIndex,setIconIndex] = useState<IconLibraryIndex>();
 useEffect(() => {
  let active = true; setFailure(''); setServiceKey(''); setLimit(80);
  const ready = catalogueReady(provider);
  if (ready) { setSnapshot(ready); return undefined; }
  loadCatalogue(provider).then(value => { if (active) { setSnapshot(value); } }, error => { if (active) { setFailure(error.message); } });
  return () => { active = false; };
 },[provider]);
 // A deliberate switch stays in effect until the selection moves to another cloud.
 useEffect(() => {
  if (!collection && selectedProvider && previousSelection.current !== selectedProvider) {
   if (selectedProvider !== (choice ?? previousSelection.current ?? projectProvider ?? downloaded[0] ?? 'azure')) { onDiscover?.(selectedProvider); }
   setChoice(undefined);
   onSearch('');
  }
  previousSelection.current = selectedProvider;
 }, [collection, selectedProvider, choice, setChoice, onSearch, onDiscover, projectProvider, downloaded]);
 const entries = useMemo(() => snapshot || installed ? paletteEntries(provider, snapshot?.entries ?? []).filter(entry => retiredMessage(entry.type) === undefined) : [], [snapshot, provider, serviceTypesVersion, installed]);
 const services = useMemo(()=>groupServices(entries),[entries]);
 const needle = search.trim().toLowerCase();
 // The vendored icon index is large; load it on the first search that could use it, never at startup.
 const searching = !collection && needle.length > 0;
 useEffect(() => { if (searching) { void loadIconLibrary().then(value => setIconIndex(value), () => undefined); } }, [searching]);
 const iconResults = useMemo(() => iconIndex ? searchIconStrip(iconIndex.icons, needle) : [], [needle, iconIndex]);
 const results = useMemo(() => needle ? entries.filter(entry => (entry.type+' '+entry.label+' '+entry.service).toLowerCase().includes(needle)) : [], [entries, needle]);
 const regions = useMemo(() => resolveProviderRegions(provider, cloudRegions), [provider, cloudRegions]);
 const region = listedRegion(defaultRegionFor(architecture, provider), regions);
 const source = cloudRegions?.[provider === 'gcp' ? 'google' : provider];
 const loading = source?.discovery === 'loading';
 const unavailable = !!source && !source.isFallback && !!region && !regions.includes(region);
 const regionSource = !source || source.isFallback ? 'Offline list' : source.stale ? 'Cached list' : 'Live account';
 const notice = loading ? 'Checking linked account…' : source?.discovery === 'unlinked' ? (provider === 'azure' ? 'Choose a signed-in subscription.' : 'Link an account in Cloud Accounts.')
  : source?.discovery === 'signInRequired' ? 'Sign in with az login, then choose your subscription.'
  : source?.discovery === 'credentials' ? (provider === 'azure' ? 'Check the linked app credentials or choose a signed-in subscription.' : 'Check the linked SDK credentials.')
  : source?.discovery === 'changed' ? 'Account changed. Refresh regions.'
  : source?.discovery === 'timedOut' ? 'Request timed out. Try again.'
  : source?.discovery === 'failed' ? 'Check account permissions and retry.'
  : unavailable ? 'Saved region unavailable. Choose another for new resources.'
  : source && !source.isFallback && !regions.length ? 'No enabled regions returned.' : '';
 const current = services.find(service => service.key === serviceKey);
 const prefix = provider+':';
 const activeSchemas = Object.values(liveSchemas ?? {}).filter(schema => schema.providerSource.replace('registry.terraform.io/', '') === snapshot?.source);
 const activeVersions = [...new Set(activeSchemas.map(schema => schema.providerVersion))];
 const schemaChoices = paletteSchemaChoices(provider);
 const bundledVersion = snapshot?.version;
 function add(entry: CatalogueEntry) { setRecent(values => [prefix+entry.type,...values.filter(value => value !== prefix+entry.type)].slice(0,12)); onAddCatalogue(entry,provider); }
 function favourite(entry: CatalogueEntry) { const key=prefix+entry.type; setFavourites(values => values.includes(key) ? values.filter(value => value !== key) : [...values,key]); }
 const policies = onAddPolicy ? policyTemplates.filter(template => (!installed || installed.resources.includes(template.creates)) && template.creates.startsWith(provider === 'gcp' ? 'google_' : provider === 'aws' ? 'aws_' : 'azurerm_')) : [];
 const policyResults = needle ? policies.filter(template => (template.title+' '+template.description+' '+template.category+' policy').toLowerCase().includes(needle)) : [];
 const policyIcon = provider === 'aws' ? 'catalog-icons/aws/aws-identity-and-access-management.svg' : provider === 'gcp' ? 'catalog-icons/gcp/gcp-policy-analyzer.svg' : 'catalog-icons/azure/azure-policy.svg';
 function policyPick(template: PolicyTemplate) {
  return <button key={template.id} className="res-pick" onClick={()=>onAddPolicy?.(template)} title={template.description}><img src={'./assets/'+policyIcon} alt=""/><span className="res-text"><span className="res-name">{template.title}</span><span className="res-type">{template.creates}</span></span></button>;
 }
 function section(id:string,title:ReactNode,children:ReactNode,count?:number) {
  return <details className="lab-category" data-section={id} key={id} open><summary>{title}<span className="spacer" />{count !== undefined && <span className="faint">{count}</span>}<ChevronDown size={12}/></summary>{children}</details>;
 }
 function tile(entry:CatalogueEntry) {
  return <div className="resource-tile" key={entry.type}>
   <button className="tile-pick" aria-label={'Add '+entry.label} title={entry.label+' · '+entry.type} draggable
    onDragStart={event => event.dataTransfer.setData('application/x-cloudforge-catalogue',JSON.stringify({provider,type:entry.type}))} onClick={()=>add(entry)}>
    <img src={'./assets/'+entry.icon} alt="" draggable={false}/><span className="t-name">{entry.label}</span>
   </button>
   <button className={'fav'+(favourites.includes(prefix+entry.type)?' on':'')} aria-label={'Favourite '+entry.label} aria-pressed={favourites.includes(prefix+entry.type)} onClick={()=>favourite(entry)}><Star size={13}/></button>
  </div>;
 }
 function row(entry:CatalogueEntry) {
  return <div className="res-row" key={entry.type}><button className="res-pick" aria-label={'Add '+entry.label} title={entry.label+' · '+entry.type} draggable
   onDragStart={event=>event.dataTransfer.setData('application/x-cloudforge-catalogue',JSON.stringify({provider,type:entry.type}))} onClick={()=>add(entry)}>
   <img src={'./assets/'+entry.icon} alt="" draggable={false}/><span className="res-text"><span className="res-name">{entry.label}</span><span className="res-type">{entry.type}</span></span>
  </button></div>;
 }
 const modules = useModuleMatches(visible ? search : '', provider);
 if (componentPanel) { return <aside id="resource-library" className="resource-sidebar" hidden={!visible}>{resizeHandle}{componentPanel}</aside>; }
 if (iconsOpen && !shapesOpen) { return <aside id="resource-library" className="resource-sidebar" hidden={!visible}>{resizeHandle}<IconLibrary onBack={() => { setIconsOpen(false); requestAnimationFrame(() => iconsButton.current?.focus()); }} onAdd={icon => onDesignAdd('icon', icon.title, undefined, libraryIconPath(icon.slug))} /></aside>; }
 if (shapesOpen) { return <aside id="resource-library" className="resource-sidebar" hidden={!visible}>{resizeHandle}<ShapeLibrary provider={provider} onReady={onReady} onPatterns={onPatterns} onResource={onAddCatalogue} onIcon={slug => onDesignAdd('icon', '', undefined, libraryIconPath(slug))} onProvider={next => { setCollection(''); setChoice(next); onSearch(''); onShapesBack(); }} onLanes={onLanes} onDrawing={onDrawing} onClose={onShapesClose} onIcons={() => { setIconsOpen(true); onShapesBack(); }} onWorkflow={()=>onTemplate('workflow')} onBack={() => { onShapesBack(); requestAnimationFrame(() => shapesButton.current?.focus()); }} onAdd={(shape,label) => onDesignAdd('shape',label,shape)} /></aside>; }
 return <Tabs.Root asChild value={tab} onValueChange={setTab}><aside id="resource-library" className="resource-sidebar" hidden={!visible}>
  {resizeHandle}
  <Tabs.List className="lab-tabs library-title" aria-label="Resource sidebar"><Tabs.Trigger value="resources">Resources</Tabs.Trigger>{onOpenTemplates && <button type="button" className="lib-templates-link" onClick={onOpenTemplates} title="Start from a graded, ready-to-deploy architecture in the Template Library">Templates<ExternalLink size={12} aria-hidden="true"/></button>}<span className="spacer"/><span className="lib-count" hidden={!!collection}>{entries.length.toLocaleString()} {entries.length === 1 ? 'type' : 'types'}</span><button aria-label="Close resource library" onClick={onClose}><PanelLeftClose size={15}/></button></Tabs.List>
  <div className="cat-head">
   <div className="lib-provider">{collection ? <img className="provider-mark" src={'./assets/provider-' + (collection === 'azuread' ? 'azuread' : 'identity') + '.svg'} alt="" draggable={false}/> : <ProviderMark provider={provider}/>}<select aria-label="Cloud provider" value={collection || provider} onChange={event=>{const value=event.target.value; onSearch(''); if (value==='identity'||value==='azuread') { setCollection(value);onBrowseIdentities?.();return; } setCollection('');const next = value as Provider;setChoice(next);onSearch('');onDiscover?.(next);}}>
    <optgroup label="Identity"><option value="identity">Identity &amp; Access</option><option value="azuread">Microsoft Entra ID</option></optgroup>
    {downloaded.length > 0 && <optgroup label="Downloaded">{downloaded.map(providerOption)}</optgroup>}
    {offline.length > 0 && <optgroup label="Bundled catalogues">{offline.map(providerOption)}</optgroup>}
   </select>{collection ? <button type="button" className="quiet-button" onClick={()=>setCollection('')}>Back</button> : <ProviderVersionPicker providerName={providerNames[provider]} bundledVersion={bundledVersion} downloaded={schemaChoices.versions} active={installed?.version} formVersions={activeVersions} onPick={onPaletteVersion ? version => onPaletteVersion(provider, version) : undefined} onUpgrade={onUpgradeProvider} onOpenLibrary={onOpenProviderLibrary}/>}</div>
   {!collection && <><label className="lib-region">
    <span>Default region</span>
    <select aria-label="Default region for new resources" aria-describedby="region-source" disabled={loading} value={region} onChange={event => onDefaultRegion?.(provider, event.target.value)}>
     <option value="">{architecture.defaultRegions?.[provider] ? 'Use project region' : 'Choose region'}</option>
     {region && !regions.includes(region) && <option disabled={unavailable} value={region}>{region}{unavailable ? ' (unavailable)' : ''}</option>}
     {regions.map(option => <option key={option} value={option}>{option}</option>)}
    </select>
   </label>
   <div className="lib-region-status">
    <span id="region-source" className="lib-docs" role="status">{regionSource} · {regions.length} {regions.length === 1 ? 'region' : 'regions'}{notice && <span>{loading && <LoaderCircle size={11} className="spin" aria-hidden="true"/>}{notice}</span>}</span>
    {provider === 'azure' && onChooseSubscription && <button type="button" className="quiet-button" onClick={onChooseSubscription} title="Choose the Azure subscription this project deploys to" aria-label="Choose Azure subscription">Subscription…</button>}
    {onDiscover && <button type="button" className="quiet-button" aria-busy={loading || undefined} disabled={loading} onClick={() => onDiscover(provider)}>{source?.discovery === 'ok' ? 'Refresh' : 'Check live'}</button>}
   </div></>}
   <label className="lab-search"><Search size={14}/><input aria-label="Search resource library" placeholder="Search resources and icons" value={search} onChange={event=>{onSearch(event.target.value);setServiceKey('');setLimit(80);}}/></label>

  </div>
  <div className="catalogue-scroll lab-catalogue">
   {collection && onIdentityDiscovery && <button type="button" className="res-pick" onClick={onIdentityDiscovery}><Search size={14}/>Find existing identities…</button>}
   {collection ? <IdentityLibrary onPattern={onPattern} directory={collection==='azuread'} search={search} revision={serviceTypesVersion} add={onAddCatalogue}/> : <>
   {needle && /identity|iam|entra|azuread|role|service.?account|principal|trust|federat|rbac/.test(needle) &&
    <button className="res-pick" onClick={()=>{setCollection('identity');onBrowseIdentities?.();}}><img className="provider-mark" src="./assets/provider-identity.svg" alt="" draggable={false}/>Search Identity &amp; Access across providers</button>}
   {failure && <p role="alert" className="lib-note">{failure}</p>}
   {!current && (modules.length > 0 || !needle) && section('modules', <><Package size={14}/>Ready-made modules</>, <div className="res-list">
    {modules.slice(0, 3).map(item => <button className="module-card" type="button" key={item.typeName} onClick={() => onImportModule({ provider, item })}><strong>{item.name}</strong><span>{item.summary}</span><small>{item.publisher} · {item.version} · {item.license}</small></button>)}
    <button className="quiet-button" type="button" onClick={() => onImportModule({ provider, query: search })}>Browse all modules…</button>
   </div>, modules.length)}
   {current ? <><div className="drill-head"><button aria-label="Back to all services" onClick={()=>setServiceKey('')}><ChevronLeft size={16}/></button><img src={'./assets/'+current.icon} alt=""/><strong>{current.label}</strong><span className="spacer"/><span className="faint">{current.entries.length}</span></div><div className="res-list">{current.entries.map(row)}</div></> :
    needle ? <>{findDiagrams(needle).length > 0 && section('diagram-results',<><Shapes size={14}/>Design</>,<DiagramResults query={needle} onAdd={onReady}/>)}{policyResults.length > 0 && section('policy-results',<><Shield size={14}/>Policies</>,<div className="res-list">{policyResults.map(policyPick)}</div>,policyResults.length)}{iconResults.length > 0 && section('icon-results',<><Images size={14}/>Icons &amp; logos</>,<div className="resource-grid">{iconResults.map(icon => { const path = libraryIconPath(icon.slug); return <div className="resource-tile" key={icon.slug}><button className="tile-pick" aria-label={'Add ' + icon.title + ' icon'} title={icon.title+' · '+icon.license} onClick={()=>onDesignAdd('icon',icon.title,undefined,path)}><img src={'./assets/'+path} alt="" loading="lazy" draggable={false}/><span className="t-name">{icon.title}</span></button></div>; })}</div>,iconResults.length)}{section('results',<><Search size={14}/>Results</>,<div className="res-list">{results.slice(0,limit).map(row)}</div>,results.length)}{results.length > limit && <button className="show-more" onClick={()=>setLimit(limit+80)}>Show more resources</button>}{snapshot && !results.length && !modules.length && !iconResults.length && <p className="lib-note faint">No matching resource or icon. Try a Terraform type such as key_vault, or an icon name such as Kubernetes.</p>}</> :
    <>
     {favourites.some(value=>value.startsWith(prefix)) && section('fav',<><Star size={14}/>Favourites</>,<div className="resource-grid">{entries.filter(entry=>favourites.includes(prefix+entry.type)).map(tile)}</div>)}
     {recent.some(value=>value.startsWith(prefix)) && section('recent',<><History size={14}/>Recently used</>,<div className="resource-grid">{recent.filter(value=>value.startsWith(prefix)).map(value=>entries.find(entry=>value === prefix+entry.type)).filter((entry):entry is CatalogueEntry=>!!entry).map(tile)}</div>)}
     <div className="lib-shortcuts"><button type="button" title="Your saved selections, with their settings" onClick={onComponentsOpen}><ComponentIcon size={14}/>Components</button>{onImportCloud && <button type="button" title="Bring in what already exists in your Azure, AWS or Google Cloud account" onClick={onImportCloud}><CloudDownload size={14}/>From cloud</button>}</div>
     {section('design',<><Shapes size={14}/>Design</>,<div className="resource-grid">{([{kind:'frame',name:'Group box',Icon:Square},{kind:'text',name:'Text',Icon:Type},{kind:'shape',name:'Shapes',Icon:Shapes},{kind:'icon',name:'Icons & logos',Icon:Images},{kind:'note',name:'Sticky note',Icon:StickyNote}] as const).map(({kind,name,Icon})=><div className="resource-tile" key={kind}><button className="tile-pick" ref={kind === 'shape' ? shapesButton : kind === 'icon' ? iconsButton : undefined} title={kind === 'icon' ? 'Brand logos, cloud and Kubernetes icons (theSVG library)' : undefined} onClick={()=>kind === 'shape' ? onShapesOpen() : kind === 'icon' ? setIconsOpen(true) : onDesignAdd(kind)}><Icon size={26}/><span className="t-name">{name}</span></button></div>)}<DiagramTiles onAdd={onReady} onAll={onDiagrams}/></div>)}
     {section('containers',<><Square size={14}/>Containers</>,<div className="res-list">
      <button className="res-pick" onClick={()=>onDesignAdd('frame','Subscription')} title="A frame for one subscription. It is drawn only and adds no Terraform."><img src={'./assets/'+frameScopeIcons.subscription} alt=""/><span className="res-name">Subscription</span></button>
      <button className="res-pick" onClick={()=>onDesignAdd('frame','Region')} title="A frame for one region. It is drawn only and adds no Terraform."><MapPin size={24}/><span className="res-name">Region</span></button>
      <button className="res-pick" onClick={()=>onDesignAdd('frame','Availability Zone')} title="A frame for one zone. It is drawn only and adds no Terraform."><Square size={24}/><span className="res-name">Availability Zone</span></button>
      {(!installed || installed.resources.includes(resourceDefinition({kind:'group',provider}).type)) && <button className="res-pick" title={resourceDefinition({kind:'group',provider}).type} onClick={()=>onAdd('group',provider)}><img src={'./assets/'+resourceDefinition({kind:'group',provider}).icon} alt=""/><span className="res-name">{provider === 'gcp' ? 'Project' : 'Resource group'}</span></button>}
      <button className="res-pick" onClick={()=>onDesignAdd('frame')} title="A plain frame, without settings"><Square size={24}/><span className="res-name">Group</span></button>
     </div>)}
     {policies.length > 0 && <details className="lab-category" data-section="policies" key="policies"><summary><Shield size={14}/>Policies<span className="spacer" /><span className="faint">{policies.length}</span><ChevronDown size={12}/></summary><p className="lib-note faint">Ready-made {provider === 'azure' ? 'Azure Policy definitions' : provider === 'aws' ? 'IAM, trust and resource policies' : 'IAM policies'}. Each adds a resource you can edit in the policy builder{provider === 'azure' ? ', then assign from its Links section' : ''}.</p><div className="res-list">{[...new Set(policies.map(template => template.category))].map(category => <Fragment key={category}><span className="lib-subhead">{category}</span>{policies.filter(template => template.category === category).map(policyPick)}</Fragment>)}</div></details>}
     {technologySections.map(name => { const list=services.filter(service=>service.section===name); if(!list.length) {return null;} const Icon=icons[name];return section(name,<><Icon size={14}/>{name}</>,<div className="resource-grid">{list.map(service=><div className="resource-tile" key={service.key}><button className="tile-pick" aria-label={'Open '+service.label+' ('+service.entries.length+')'} title={service.label+' · '+service.entries.length+(service.entries.length===1?' resource type':' resource types')} onClick={()=>setServiceKey(service.key)}><img src={'./assets/'+service.icon} alt="" draggable={false}/><span className="t-name">{service.label}</span></button></div>)}</div>,list.length);})}
    </>}
  </>}
  </div>
 </aside></Tabs.Root>;
});
