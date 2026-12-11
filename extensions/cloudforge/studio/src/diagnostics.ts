/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { listedRegion } from './regionMatch.ts';
import type { Architecture, Resource } from './model.ts';
import { checkDraft } from './model.ts';
import { resourceDefinition } from './fixture.ts';
import { editableFields, fieldIssue, resourceFormIssues } from './formDefinition.ts';
import { bindingKey, fieldTargetPath, hasRefBinding } from './fieldBindings.ts';
import { getDef } from './cloudlab-core/catalog/index.ts';
import { inheritedReferences, resourceAncestors, resourcePlacement } from './resourceHierarchy.ts';
import type { LiveSchemaMap } from './liveSchema.ts';
import { policyDiagnostics } from './policyDocuments.ts';
import { outputFindings } from './outputs.ts';
import { extraFieldValue } from './additionalTerraform.ts';
import { addressFindings, addressRanges, parentNetwork } from './networkAddressing.ts';
import { providerFormFindings } from './providerFormRules.ts';
import { retiredMessage } from './providerRules.ts';

/** One place a diagnostic points at: a resource and, when known, the inspector field path. */
export type DiagnosticTarget = {resourceId:string;path?:string};
/** A Terraform source position reported by the engine, relative to the architecture root. */
export type DiagnosticLocation = {fileName:string;line?:number;column?:number};
export type Diagnostic = {id:string;resourceId:string;severity:'error'|'warning';path?:string;message:string;source?:'local'|'graph'|'validation'|'cli';code?:string;remediation?:string;
	/** Every resource involved, when there is more than one (for example two overlapping networks). */
	targets?:readonly DiagnosticTarget[];
	/** The Terraform source revision the check ran against; host checks only. */
	sourceRevision?:string;
	location?:DiagnosticLocation};

/** A host diagnostic is stale when it ran on an earlier source revision or its resource no longer exists. */
export function isStaleDiagnostic(finding:Diagnostic, architecture:Architecture, currentRevision?:string):boolean {
	if(finding.sourceRevision&&currentRevision&&finding.sourceRevision!==currentRevision){return true;}
	const ids=(finding.targets?.length?finding.targets.map(target=>target.resourceId):[finding.resourceId]).filter(Boolean);
	return finding.source!==undefined&&finding.source!=='local'&&ids.length>0&&!finding.location&&ids.some(id=>!architecture.resources.some(resource=>resource.id===id));
}
const ranges = addressRanges;

const regionKeyOf = (value?: string): string => (value ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

/** A resource's effective location: its own setting, then the nearest container's, then its region label. */
export function effectiveLocation(architecture: Architecture, resource: Resource): string {
	const seen = new Set<string>();
	let current: Resource | undefined = resource;
	while (current && !seen.has(current.id)) {
		seen.add(current.id);
		const value = current.settings.location || current.settings.region;
		if (value) { return value; }
		current = current.parentId ? architecture.resources.find(item => item.id === current!.parentId) : undefined;
	}
	return resource.region ?? '';
}

/**
 * Cross-region mismatches a container hierarchy would otherwise hide: an Azure child whose
 * explicit location differs from its container's, and a GCP instance whose zone is outside
 * its parent subnetwork's region. Inherited locations never warn (they cannot differ).
 */
export function regionMismatchFindings(architecture: Architecture): { resourceId: string; path: string; message: string }[] {
	const findings: { resourceId: string; path: string; message: string }[] = [];
	for (const resource of architecture.resources) {
		const parent = resource.parentId ? architecture.resources.find(item => item.id === resource.parentId) : undefined;
		if (!parent) { continue; }
		if (resource.provider === 'azure' && resource.settings.location) {
			const parentLocation = effectiveLocation(architecture, parent);
			if (parentLocation && regionKeyOf(parentLocation) !== regionKeyOf(resource.settings.location)) {
				findings.push({ resourceId: resource.id, path: 'location', message: `Location ${resource.settings.location} differs from parent ${parent.name} location ${parentLocation}. Resources in a container must share its region.` });
			}
			continue;
		}
		if (resourceDefinition(resource).type === 'google_compute_instance' && resource.settings.zone) {
			const zoneRegion = resource.settings.zone.replace(/-[a-z]$/, '');
			const subnetRegion = parent.settings.region;
			if (subnetRegion && zoneRegion !== subnetRegion) {
				findings.push({ resourceId: resource.id, path: 'zone', message: `Zone ${resource.settings.zone} is not in subnetwork region ${subnetRegion}. The instance zone must be inside the subnetwork's region.` });
			}
		}
	}
	return findings;
}

/** Deterministic local feedback; this never represents a Terraform/provider validation run. */
export function architectureDiagnostics(architecture:Architecture, liveSchemas?: LiveSchemaMap):Diagnostic[] {
	const out:Diagnostic[]=[]; const add=(resourceId:string,severity:Diagnostic['severity'],message:string,path?:string)=>out.push({id:[resourceId,path??'',severity,message].join(':'),resourceId,severity,message,path,source:'local'});
	for(const finding of checkDraft(architecture)){add(finding.resourceId,'error',finding.message,'name');}
	for(const resource of architecture.resources){
		const typeName = resourceDefinition(resource).type;
		const retired = retiredMessage(typeName); if (retired) { add(resource.id, 'warning', 'Retired resource type: ' + retired + ' New projects can\'t add it from the palette.'); }
		for(const message of resourceFormIssues(resource,architecture.variables,architecture,liveSchemas)){const at=message.indexOf(':');add(resource.id,'error',message,at>=0?message.slice(0,at).replace(/\[\d+\]/g,''):undefined);}
		const inheritedPaths = new Set(inheritedReferences(architecture, resource).map(reference => reference.path.join('.')));
		for(const field of editableFields(resource,liveSchemas)){
			if(field.name==='name'){continue;}
			const setting=Object.keys(resource.settings).find(name=>fieldTargetPath(resource,{kind:'setting',name}).join('.')===field.name);
			const target=field.name==='location'||field.name==='region'?{kind:'region' as const}:{kind:'setting' as const,name:setting??field.name};
			// A value configured in Terraform (an expression such as azurerm_resource_group.rg.name) is set, not missing.
			if(extraFieldValue(resource,target)!==undefined){continue;}
			if(inheritedPaths.has(field.name)||resource.fieldBindings?.[bindingKey(target)]||hasRefBinding(resource.resourceRefs?.[bindingKey(target)])){continue;}
			// A location the provider fixes (one allowed value, e.g. global) is written as that value, whatever the region.
			let value=target.kind==='region'?(field.options?.length===1?field.options[0]:listedRegion(resource.region,field.options??[])):resource.settings[setting??field.name]??'';
			if(!resource.catalogue&&field.type==='list'&&value&&!value.startsWith('[')){value=JSON.stringify([value]);}
			if(field.type==='bool'&&['Enabled','Disabled'].includes(value)){value=value==='Enabled'?'true':'false';}
			const issue=fieldIssue(value,field); if(issue){add(resource.id,'error',field.name+': '+issue,field.name);}
		}
		if(resource.parentId&&!resourcePlacement(architecture,resource,resource.parentId).ok){add(resource.id,'error','The parent container is incompatible. Choose a compatible parent or move to the canvas.','parent');}
		if(resourceAncestors(architecture,resource).some(parent=>parent.parentId===resource.id)){add(resource.id,'error','The container hierarchy contains a cycle.','parent');}
		if(!getDef(typeName)&&!liveSchemas?.[typeName]&&resource.kind!=='module'){add(resource.id,'warning','Only primitive catalogue fields are checked; a complete nested schema is unavailable.');}
		for(const item of ranges(resource,architecture)){
			if(resource.fieldBindings?.[bindingKey({kind:'setting',name:item.name})]||item.value.startsWith('var.')||item.fromExpression){continue;}
			if(item.value.includes(':')){if(!item.ipv6){add(resource.id,'error','Enter a valid IPv6 CIDR range (for example fd00:10:20::/48).',fieldTargetPath(resource,{kind:'setting',name:item.name}).join('.'));}}
			else if(item.value&&!item.range){add(resource.id,'error','Enter a valid IPv4 CIDR range.',fieldTargetPath(resource,{kind:'setting',name:item.name}).join('.'));}
		}
		if(resource.kind==='subnet'||['azurerm_subnet','aws_subnet','google_compute_subnetwork'].includes(resourceDefinition(resource).type)){
			const parent=parentNetwork(architecture,resource);
			const outer=parent?ranges(parent,architecture).flatMap(item=>item.range?[item.range]:[]):[];
			for(const item of ranges(resource,architecture)){if(item.range&&outer.length&&!outer.some(range=>range.start<=item.range!.start&&range.end>=item.range!.end)){add(resource.id,'error','Subnet range '+item.value+' is outside the network\'s address space ('+ranges(parent!,architecture).map(entry=>entry.value).join(', ')+'). Use a range inside it.',fieldTargetPath(resource,{kind:'setting',name:item.name}).join('.'));}}
		}
	}
	for(const finding of regionMismatchFindings(architecture)){add(finding.resourceId,'warning',finding.message,finding.path);}
	for(const finding of addressFindings(architecture)){add(finding.resourceId,finding.severity,finding.message,finding.path);}
	for(const finding of providerFormFindings(architecture)){add(finding.resourceId,finding.severity,finding.message,finding.path);}
	for(const finding of securityRuleFindings(architecture)){add(finding.resourceId,finding.severity,finding.message,finding.path);}
	for(const finding of policyDiagnostics(architecture)){add(finding.resourceId,finding.severity,finding.message,finding.path);}
	for(const finding of outputFindings(architecture,liveSchemas)){if(finding.resourceId){add(finding.resourceId,finding.severity,finding.message,'outputs');}}
	const networks=architecture.resources.filter(resource=>['azurerm_virtual_network','aws_vpc'].includes(resourceDefinition(resource).type));
	for(let index=0;index<networks.length;index++){for(const other of networks.slice(index+1)){const resource=networks[index];if(resource.provider!==other.provider){continue;}if(ranges(resource).some(a=>a.range&&ranges(other).some(b=>b.range&&a.range!.start<=b.range.end&&b.range.start<=a.range!.end))){const rangePath=(network:Resource)=>{const first=ranges(network)[0];return first?fieldTargetPath(network,{kind:'setting',name:first.name}).join('.'):'address_space';};const path=rangePath(resource);out.push({id:[resource.id,other.id,'overlap'].join(':'),resourceId:resource.id,severity:'warning',message:'Address ranges overlap with '+other.name+'. Review before connecting these networks.',path,source:'local',targets:[{resourceId:resource.id,path},{resourceId:other.id,path:rangePath(other)}]});}}}
	return [...new Map(out.map(item=>[[item.resourceId,item.severity,item.path,item.message.replace(/^.*?: /,'')].join('|'),item])).values()];
}

/** Separate rule resources and the field that points at their group, per inline-rule resource type. */
const separateRules: Record<string, { readonly inline: readonly string[]; readonly rules: Readonly<Record<string, string>> }> = {
	azurerm_network_security_group: { inline: ['security_rule'], rules: { azurerm_network_security_rule: 'network_security_group_name' } },
	aws_security_group: { inline: ['ingress', 'egress'], rules: { aws_security_group_rule: 'security_group_id', aws_vpc_security_group_ingress_rule: 'security_group_id', aws_vpc_security_group_egress_rule: 'security_group_id' } },
	azurerm_route_table: { inline: ['route'], rules: { azurerm_route: 'route_table_name' } },
	aws_route_table: { inline: ['route'], rules: { aws_route: 'route_table_id' } },
};

const NSG_FORBIDDEN_SUBNET_NAMES = new Set(['AzureFirewallSubnet', 'AzureFirewallManagementSubnet', 'RouteServerSubnet']);
const NSG_EXCLUSIVITY_PAIRS: ReadonlyArray<[string, string]> = [
	['source_port_range', 'source_port_ranges'],
	['destination_port_range', 'destination_port_ranges'],
	['source_address_prefix', 'source_address_prefixes'],
	['destination_address_prefix', 'destination_address_prefixes'],
];
const PUBLIC_SOURCE_PREFIXES = new Set(['*', 'internet', 'any', '0.0.0.0/0', '::/0']);
const SENSITIVE_ADMIN_PORTS = new Set(['*', '22', '3389', '5985', '5986']);

function nonEmptyRuleValue(value: string | undefined): boolean {
	if (!value) { return false; }
	const trimmed = value.trim();
	if (!trimmed || trimmed === '[]') { return false; }
	try {
		const parsed: unknown = JSON.parse(trimmed);
		if (Array.isArray(parsed)) { return parsed.some(item => typeof item === 'string' ? item.trim().length > 0 : item != null); }
	} catch { /* plain text */ }
	return true;
}

function ruleValuesList(value: string | undefined): string[] {
	if (!value) { return []; }
	const trimmed = value.trim();
	if (!trimmed) { return []; }
	try {
		const parsed: unknown = JSON.parse(trimmed);
		if (Array.isArray(parsed)) { return parsed.map(item => String(item).trim()).filter(Boolean); }
	} catch { /* plain text */ }
	return [trimmed];
}

function linkedResourceId(architecture: Architecture, resource: Resource, field: string): string | undefined {
	const direct = resource.resourceRefs?.[bindingKey({ kind: 'setting', name: field })]?.refs[0]?.resourceId;
	if (direct) { return direct; }
	return inheritedReferences(architecture, resource).find(ref => ref.path.join('.') === field)?.source.id;
}

/**
 * Rule and association checks Azure and AWS would reject or that Terraform warns about:
 * - NSG inline `security_rule` blocks and separate `azurerm_network_security_rule` resources:
 *   priority range (100–4096), unique priority per direction, unique rule names, singular/plural
 *   port & address exclusivity, and risky public admin-port exposure warnings.
 * - Inline vs. separate rule mixing on NSGs, AWS security groups, and route tables.
 * - Single-slot 1-to-1 association conflicts (only one NSG per subnet/NIC, one route table per subnet),
 *   forbidden NSG associations on reserved Azure subnets, and unassociated NSGs that have rules.
 */
export function securityRuleFindings(architecture: Architecture): { resourceId: string; severity: Diagnostic['severity']; message: string; path: string }[] {
	const out: { resourceId: string; severity: Diagnostic['severity']; message: string; path: string }[] = [];
	const byId = new Map(architecture.resources.map(item => [item.id, item]));

	const checkRuleShape = (resourceId: string, label: string, values: Record<string, string | undefined>, pathPrefix: string) => {
		for (const [singular, plural] of NSG_EXCLUSIVITY_PAIRS) {
			if (nonEmptyRuleValue(values[singular]) && nonEmptyRuleValue(values[plural])) {
				out.push({
					resourceId,
					severity: 'error',
					message: label + ': set either ' + singular + ' or ' + plural + ', not both.',
					path: pathPrefix + singular,
				});
			}
		}
		const direction = (values.direction ?? 'Inbound').trim().toLowerCase();
		const access = (values.access ?? 'Allow').trim().toLowerCase();
		if (direction === 'inbound' && access === 'allow') {
			const sources = [...ruleValuesList(values.source_address_prefix), ...ruleValuesList(values.source_address_prefixes)].map(item => item.toLowerCase());
			const ports = [...ruleValuesList(values.destination_port_range), ...ruleValuesList(values.destination_port_ranges)];
			const exposedPort = ports.find(port => SENSITIVE_ADMIN_PORTS.has(port));
			if (sources.some(src => PUBLIC_SOURCE_PREFIXES.has(src)) && exposedPort) {
				out.push({
					resourceId,
					severity: 'warning',
					message: label + ': allows public inbound traffic to port ' + exposedPort + ' from ' + (sources[0] || '*') + '. Restrict source_address_prefix or use Azure Bastion.',
					path: pathPrefix + 'destination_port_range',
				});
			}
		}
	};

	// Track separate azurerm_network_security_rule resources grouped by target NSG.
	const separateNsgRules = new Map<string, Resource[]>();
	for (const resource of architecture.resources) {
		if (resourceDefinition(resource).type !== 'azurerm_network_security_rule') { continue; }
		const nsgId = linkedResourceId(architecture, resource, 'network_security_group_name') ?? '__unlinked__';
		const list = separateNsgRules.get(nsgId) ?? [];
		list.push(resource);
		separateNsgRules.set(nsgId, list);
	}

	// Track single-slot 1-to-1 associations and associated NSGs.
	const subnetNsgAssocs = new Map<string, Resource[]>();
	const nicNsgAssocs = new Map<string, Resource[]>();
	const subnetRtAssocs = new Map<string, Resource[]>();
	const associatedNsgIds = new Set<string>();

	for (const resource of architecture.resources) {
		const type = resourceDefinition(resource).type;
		if (type === 'azurerm_subnet_network_security_group_association') {
			const subnetId = linkedResourceId(architecture, resource, 'subnet_id');
			const nsgId = linkedResourceId(architecture, resource, 'network_security_group_id');
			if (nsgId) { associatedNsgIds.add(nsgId); }
			if (subnetId) {
				const list = subnetNsgAssocs.get(subnetId) ?? [];
				list.push(resource);
				subnetNsgAssocs.set(subnetId, list);
				const subnet = byId.get(subnetId);
				if (subnet && NSG_FORBIDDEN_SUBNET_NAMES.has(subnet.name.trim())) {
					out.push({
						resourceId: resource.id,
						severity: 'error',
						message: 'Azure does not allow associating a network security group with ' + subnet.name + '.',
						path: 'subnet_id',
					});
				}
			}
		} else if (type === 'azurerm_network_interface_security_group_association') {
			const nicId = linkedResourceId(architecture, resource, 'network_interface_id');
			const nsgId = linkedResourceId(architecture, resource, 'network_security_group_id');
			if (nsgId) { associatedNsgIds.add(nsgId); }
			if (nicId) {
				const list = nicNsgAssocs.get(nicId) ?? [];
				list.push(resource);
				nicNsgAssocs.set(nicId, list);
			}
		} else if (type === 'azurerm_subnet_route_table_association') {
			const subnetId = linkedResourceId(architecture, resource, 'subnet_id');
			if (subnetId) {
				const list = subnetRtAssocs.get(subnetId) ?? [];
				list.push(resource);
				subnetRtAssocs.set(subnetId, list);
			}
		}
	}

	for (const [subnetId, list] of subnetNsgAssocs) {
		if (list.length > 1) {
			const subnet = byId.get(subnetId);
			for (const assoc of list.slice(1)) {
				out.push({
					resourceId: assoc.id,
					severity: 'error',
					message: 'Azure allows only one NSG association per subnet (' + (subnet?.name ?? subnetId) + ' has ' + list.length + '). Remove the duplicate association.',
					path: 'subnet_id',
				});
			}
		}
	}
	for (const [nicId, list] of nicNsgAssocs) {
		if (list.length > 1) {
			const nic = byId.get(nicId);
			for (const assoc of list.slice(1)) {
				out.push({
					resourceId: assoc.id,
					severity: 'error',
					message: 'Azure allows only one NSG association per network interface (' + (nic?.name ?? nicId) + ' has ' + list.length + '). Remove the duplicate association.',
					path: 'network_interface_id',
				});
			}
		}
	}
	for (const [subnetId, list] of subnetRtAssocs) {
		if (list.length > 1) {
			const subnet = byId.get(subnetId);
			for (const assoc of list.slice(1)) {
				out.push({
					resourceId: assoc.id,
					severity: 'error',
					message: 'Azure allows only one route table association per subnet (' + (subnet?.name ?? subnetId) + ' has ' + list.length + '). Remove the duplicate association.',
					path: 'subnet_id',
				});
			}
		}
	}

	// Validate separate azurerm_network_security_rule resources per NSG.
	for (const [, rules] of separateNsgRules) {
		const seenPriority = new Map<string, Resource[]>();
		const seenName = new Map<string, Resource[]>();
		for (const rule of rules) {
			const ruleName = (rule.settings.name || rule.name).trim();
			checkRuleShape(rule.id, 'azurerm_network_security_rule ' + ruleName, rule.settings, '');
			if (ruleName) {
				const byName = seenName.get(ruleName.toLowerCase()) ?? [];
				byName.push(rule);
				seenName.set(ruleName.toLowerCase(), byName);
			}
			const priority = rule.settings.priority?.trim();
			if (!priority || priority.startsWith('var.')) { continue; }
			const number = Number(priority);
			if (!Number.isInteger(number) || number < 100 || number > 4096) {
				out.push({ resourceId: rule.id, severity: 'error', message: ruleName + ': priority must be a whole number from 100 to 4096.', path: 'priority' });
				continue;
			}
			const key = (rule.settings.direction || 'Inbound') + ' ' + number;
			const list = seenPriority.get(key) ?? [];
			list.push(rule);
			seenPriority.set(key, list);
		}
		for (const [key, list] of seenPriority) {
			if (list.length > 1) {
				const [direction, priority] = key.split(' ');
				for (const dup of list.slice(1)) {
					out.push({ resourceId: dup.id, severity: 'error', message: 'Priority ' + priority + ' is used by ' + list.length + ' ' + direction.toLowerCase() + ' security rules on the same NSG. Azure needs a unique priority per direction.', path: 'priority' });
				}
			}
		}
		for (const [, list] of seenName) {
			if (list.length > 1) {
				const dupName = (list[0].settings.name || list[0].name).trim();
				for (const dup of list.slice(1)) {
					out.push({ resourceId: dup.id, severity: 'error', message: 'Duplicate rule name "' + dupName + '" on the same NSG. Azure requires unique security rule names.', path: 'name' });
				}
			}
		}
	}

	for (const resource of architecture.resources) {
		const type = resourceDefinition(resource).type;
		if (type === 'azurerm_network_security_group') {
			const seen = new Map<string, number>();
			const seenNames = new Map<string, number>();
			const inlineRules = resource.blocks.filter(block => block.type === 'security_rule');
			for (const rule of inlineRules) {
				const ruleLabel = 'security_rule ' + (rule.values.name || rule.values.priority || '');
				checkRuleShape(resource.id, ruleLabel.trim(), rule.values, 'security_rule.');
				const ruleName = rule.values.name?.trim();
				if (ruleName) { seenNames.set(ruleName.toLowerCase(), (seenNames.get(ruleName.toLowerCase()) ?? 0) + 1); }
				const priority = rule.values.priority?.trim();
				if (!priority || priority.startsWith('var.')) { continue; }
				const number = Number(priority);
				if (!Number.isInteger(number) || number < 100 || number > 4096) { out.push({ resourceId: resource.id, severity: 'error', message: 'security_rule ' + (rule.values.name || priority) + ': priority must be a whole number from 100 to 4096.', path: 'security_rule.priority' }); continue; }
				const key = (rule.values.direction || 'Inbound') + ' ' + number;
				seen.set(key, (seen.get(key) ?? 0) + 1);
			}
			for (const [key, count] of seen) { if (count > 1) { const [direction, priority] = key.split(' '); out.push({ resourceId: resource.id, severity: 'error', message: 'Priority ' + priority + ' is used by ' + count + ' ' + direction.toLowerCase() + ' security rules. Azure needs a unique priority per direction.', path: 'security_rule.priority' }); } }
			for (const [lowerName, count] of seenNames) { if (count > 1) { out.push({ resourceId: resource.id, severity: 'error', message: 'Duplicate rule name "' + lowerName + '" (' + count + ' inline security rules). Azure requires unique rule names.', path: 'security_rule.name' }); } }
			const hasRules = inlineRules.length > 0 || (separateNsgRules.get(resource.id)?.length ?? 0) > 0;
			if (hasRules && !associatedNsgIds.has(resource.id)) {
				out.push({
					resourceId: resource.id,
					severity: 'warning',
					message: 'This NSG has rules configured but is not associated with any subnet or network interface. Add an association under Links so its rules take effect.',
					path: 'security_rule',
				});
			}
		}
		const style = separateRules[type];
		if (!style || !resource.blocks.some(block => style.inline.includes(block.type))) { continue; }
		const separate = architecture.resources.filter(other => {
			const field = style.rules[resourceDefinition(other).type];
			return !!field && !!other.resourceRefs?.[bindingKey({ kind: 'setting', name: field })]?.refs.some(ref => ref.resourceId === resource.id);
		});
		if (separate.length) { out.push({ resourceId: resource.id, severity: 'warning', message: 'Inline ' + style.inline.join('/') + ' blocks and ' + separate.length + ' separate rule resource' + (separate.length === 1 ? '' : 's') + ' (' + separate.map(other => other.name).join(', ') + ') both manage these rules. Terraform keeps overwriting one with the other: use one style.', path: style.inline[0] }); }
	}
	return out;
}
