import type { Architecture, CatalogueEntry, Provider } from './model.ts';
import { coreIcon, registerCatalogueIcons } from './coreIcons.ts';
import { catalogueIconSeed } from './catalogueIconSeed.ts';

export interface CatalogueSnapshot { provider: Provider; version: string; source: string; entries: CatalogueEntry[]; }
const snapshots = new Map<Provider, Promise<CatalogueSnapshot>>();
const resolved = new Map<Provider, CatalogueSnapshot>();

/** Palette icon of every resource type in the provider catalogues loaded so far. */
const iconByType = new Map<string, string>();
const iconListeners = new Set<() => void>();
let iconVersion = 0;

/** Records the palette icons of a loaded catalogue so canvas nodes projected from Terraform show the same icon. */
export function recordCatalogueIcons(entries: readonly Pick<CatalogueEntry, 'type' | 'icon'>[]) {
 let changed = false;
 for (const entry of entries) {
  if (typeof entry.type === 'string' && typeof entry.icon === 'string' && entry.icon && iconByType.get(entry.type) !== entry.icon) { iconByType.set(entry.type, entry.icon); changed = true; }
 }
 if (changed) { iconVersion++; for (const listener of iconListeners) { listener(); } }
}
/** The palette icon for a resource type, once its provider catalogue has loaded. */
export function catalogueIconFor(type: string): string | undefined { return iconByType.get(type); }
export function subscribeCatalogueIcons(listener: () => void) { iconListeners.add(listener); return () => { iconListeners.delete(listener); }; }
export function catalogueIconsVersion() { return iconVersion; }

// Every node knows its catalogue icon on the first paint. The full catalogues load only for the palette.
const seededIcons = Object.entries(catalogueIconSeed).flatMap(([icon, types]) => types.split(' ').map(type => ({ type, icon })));
registerCatalogueIcons(seededIcons);
recordCatalogueIcons(seededIcons.map(entry => ({ type: entry.type, icon: coreIcon(entry.type, entry.icon) })));

/** Provider snapshots load independently, without bundling thousands of definitions into startup JS. */
export function loadCatalogue(provider: Provider): Promise<CatalogueSnapshot> {
 let snapshot = snapshots.get(provider);
 if (!snapshot) {
  snapshot = fetch('./assets/catalogue/' + provider + '.json').then(async response => {
   if (!response.ok) { throw new Error('The provider catalogue could not be loaded.'); }
   const value = await response.json() as CatalogueSnapshot;
   registerCatalogueIcons(value.entries);
   const loaded = { ...value, entries: value.entries.map(entry => ({ ...entry, icon: coreIcon(entry.type, entry.icon), providerVersion: value.version, providerSource: value.source })) };
   recordCatalogueIcons(loaded.entries);
   resolved.set(provider, loaded);
   return loaded;
  }).catch(error => { snapshots.delete(provider); throw error; });
  snapshots.set(provider, snapshot);
 }
 return snapshot;
}

/** The catalogue last read for this provider, if that read has already finished. */
export function catalogueReady(provider: Provider): CatalogueSnapshot | undefined {
 return resolved.get(provider);
}

/** Replace stale saved icons with the current type icon once the catalogue has loaded. Returns the same object when nothing changes. */
export function withCatalogueIcons(architecture: Architecture): Architecture {
 let changed = false;
 const resources = architecture.resources.map(resource => {
  if (!resource.catalogue) { return resource; }
  const icon = coreIcon(resource.catalogue.type, resource.catalogue.icon);
  if (icon === resource.catalogue.icon) { return resource; }
  changed = true;
  return { ...resource, catalogue: { ...resource.catalogue, icon } };
 });
 return changed ? { ...architecture, resources } : architecture;
}

export const technologySections = ['Compute', 'Network', 'Storage', 'Database', 'Security & Identity', 'Integration', 'Monitoring', 'AI & ML', 'Analytics', 'Management', 'Other'];
export function sectionFor(category: string) {
 return ({Networking:'Network', Containers:'Compute', Security:'Security & Identity', Identity:'Security & Identity', Messaging:'Integration'} as Record<string,string>)[category] ?? (technologySections.includes(category) ? category : 'Other');
}
/** Palette tiles whose service has an official icon that no single member type's icon matches. */
const serviceIcons: Readonly<Record<string, string>> = {
 'app service': 'catalog-icons/azure/azure-app-services.svg',
};
export function groupServices(entries: CatalogueEntry[]) {
 const groups = new Map<string,{key:string;label:string;section:string;icon:string;entries:CatalogueEntry[]}>();
 for (const entry of entries) {
  const label = entry.service.replace(/\s*\(.*?\)\s*/g,' ').trim() || entry.service;
  const key = label.toLowerCase();
  let service = groups.get(key);
  if (!service) { service = { key,label,section:sectionFor(entry.category),icon:entry.icon,entries:[] }; groups.set(key, service); }
  service.entries.push(entry);
 }
 for (const group of groups.values()) {
  group.entries.sort((a,b)=>Number(!!b.curated)-Number(!!a.curated)||a.label.localeCompare(b.label));
  const best=group.entries.find(entry=>entry.curated)??group.entries.filter(entry=>entry.iconMatch==='type').sort((a,b)=>a.type.length-b.type.length)[0]??group.entries.find(entry=>entry.iconMatch!=='generic')??group.entries[0];
  group.icon=serviceIcons[group.key]??best.icon;
 }
 return [...groups.values()].sort((a,b)=>a.label.localeCompare(b.label));
}

/** Resource types listed by an imported provider schema snapshot (`listCatalogueTypes` via the host). */
export interface ServiceCatalogueTypes { provider: Provider | 'azuread'; dataSources?: readonly string[]; readonly configurationFields?: readonly string[]; version: string; resources: readonly string[]; readonly versions?: readonly string[]; readonly bundled?: boolean; }

const genericIcons: Record<Provider, string> = {
 azure: 'catalog-icons/azure/azure-key-vaults.svg',
 aws: 'catalog-icons/aws/aws-management-console.svg',
 gcp: 'catalog-icons/gcp/gcp-cloud-generic.svg',
};
const typePrefixes: Record<string, string> = { azuread: 'azuread_', azure: 'azurerm_', aws: 'aws_', gcp: 'google_' };
const serviceTypes = new Map<ServiceCatalogueTypes['provider'], ServiceCatalogueTypes>();
/** Downloaded schema versions per provider and whether the palette uses the bundled catalogue instead. */
const schemaChoices = new Map<ServiceCatalogueTypes['provider'], { versions: readonly string[]; bundled: boolean }>();
const listeners = new Set<() => void>();
let serviceTypesVersion = 0;

function labelFor(type: string, prefix: string) {
 return type.slice(type.startsWith(prefix) ? prefix.length : 0).split('_').filter(Boolean).map(word => word[0].toUpperCase() + word.slice(1)).join(' ') || type;
}

export function registerServiceTypes(inventory: readonly ServiceCatalogueTypes[]) {
 serviceTypes.clear();
 schemaChoices.clear();
 for (const value of inventory) {
  const prefix = typePrefixes[value.provider];
  if (!prefix) { continue; }
  const versions = (value.versions ?? (value.version ? [value.version] : [])).filter(version => /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]{1,32})?$/.test(version)).slice(0, 50);
  schemaChoices.set(value.provider, { versions, bundled: value.bundled === true });
  if (value.bundled) { continue; }
  const resources = [...new Set(value.resources.filter(type => /^[a-z0-9_]{1,128}$/.test(type) && type.startsWith(prefix)).slice(0, 5000))];
  const dataSources = value.dataSources?.filter(type => /^[a-z0-9_]{1,128}$/.test(type) && type.startsWith(prefix)).slice(0, 5000);
  if (resources.length || dataSources?.length) { serviceTypes.set(value.provider, { ...value, resources, ...(dataSources ? { dataSources } : {}) }); }
 }
 serviceTypesVersion++;
 for (const listener of listeners) { listener(); }
}

export function downloadedCatalogue(provider: ServiceCatalogueTypes['provider']) { return serviceTypes.get(provider); }
/** Downloaded schema versions the palette can switch between, newest first, and whether the bundled catalogue is in use. */
export function paletteSchemaChoices(provider: ServiceCatalogueTypes['provider']) { return schemaChoices.get(provider) ?? { versions: [], bundled: false }; }

/** Use curated labels and icons only for types the installed schema actually exposes. */
export function paletteEntries(provider: Provider, bundled: readonly CatalogueEntry[]): readonly CatalogueEntry[] {
 const listed = downloadedCatalogue(provider);
 if (!listed) { return bundled; }
 const allowed = new Set(listed.resources);
 const entries = [...bundled.filter(entry => allowed.has(entry.type)), ...serviceOnlyEntries(provider, bundled)];
 return entries.map(entry => ({ ...entry, providerVersion: listed.version, providerSource: 'hashicorp/' + typePrefixes[provider].slice(0, -1) }));
}

export function subscribeServiceTypes(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function serviceTypesSnapshot() { return serviceTypesVersion; }

/**
 * Entries for resource types the imported snapshot has but the bundled catalogue lacks (for example
 * after importing a newer provider release). They use a generic icon; the inspector loads their live
 * form from the same snapshot, so no field list is bundled here.
 */
export function serviceOnlyEntries(provider: Provider, bundled: readonly CatalogueEntry[]): CatalogueEntry[] {
 const listed = serviceTypes.get(provider);
 if (!listed) { return []; }
 const known = new Set(bundled.map(entry => entry.type));
 const prefix = typePrefixes[provider];
 return listed.resources.filter(type => !known.has(type)).map(type => ({
  type, label: labelFor(type, prefix), service: 'Imported schema ' + listed.version, category: 'Other',
  icon: genericIcons[provider], fields: [], curated: false, iconMatch: 'generic',
 }));
}
