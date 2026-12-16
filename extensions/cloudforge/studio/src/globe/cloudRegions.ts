/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Where each public cloud region is, for the deployment globe. Coordinates are the metro area the
 * provider names for the region (city level, not a data centre address). Azure regions are keyed by
 * their ARM name (`uksouth`) and also match their display name ("UK South"); AWS and Google Cloud
 * by their code. Zones (`us-east-1a`, `europe-west2-b`, Azure `1`/`2`/`3`) resolve to their region.
 */

export type GlobeProvider = 'aws' | 'azure' | 'gcp';

export interface CloudRegion {
	readonly provider: GlobeProvider;
	/** Provider code: `us-east-1`, `uksouth`, `europe-west2`. */
	readonly code: string;
	/** Display name the provider uses: "US East (N. Virginia)", "UK South", "London". */
	readonly name: string;
	readonly city: string;
	readonly lat: number;
	readonly lng: number;
	/** Number of availability zones the provider documents for the region (0 = none). */
	readonly zones: number;
}

/** Brand colours. Google Cloud uses its red (#EA4335): its blue read as Azure on the globe. */
export const PROVIDER_COLORS: Readonly<Record<GlobeProvider, string>> = { aws: '#FF9900', azure: '#0089D6', gcp: '#EA4335' };
/** Provider marks shipped with Studio (relative to the webview's base, media/studio). */
export const PROVIDER_LOGOS: Readonly<Record<GlobeProvider, string>> = { aws: './assets/provider-aws.svg', azure: './assets/provider-azure.svg', gcp: './assets/provider-gcp.svg' };
export const PROVIDER_NAMES: Readonly<Record<GlobeProvider, string>> = { aws: 'AWS', azure: 'Azure', gcp: 'Google Cloud' };

type Row = readonly [code: string, name: string, city: string, lat: number, lng: number, zones: number];

const AWS: readonly Row[] = [
	['us-east-1', 'US East (N. Virginia)', 'Ashburn', 38.95, -77.45, 6],
	['us-east-2', 'US East (Ohio)', 'Columbus', 39.96, -83.0, 3],
	['us-west-1', 'US West (N. California)', 'San Jose', 37.34, -121.89, 3],
	['us-west-2', 'US West (Oregon)', 'Boardman', 45.84, -119.7, 4],
	['us-gov-east-1', 'AWS GovCloud (US-East)', 'Columbus', 40.1, -82.8, 3],
	['us-gov-west-1', 'AWS GovCloud (US-West)', 'Portland', 45.52, -122.68, 3],
	['ca-central-1', 'Canada (Central)', 'Montréal', 45.5, -73.57, 3],
	['ca-west-1', 'Canada West (Calgary)', 'Calgary', 51.05, -114.07, 3],
	['mx-central-1', 'Mexico (Central)', 'Querétaro', 20.59, -100.39, 3],
	['sa-east-1', 'South America (São Paulo)', 'São Paulo', -23.55, -46.63, 3],
	['eu-west-1', 'Europe (Ireland)', 'Dublin', 53.35, -6.26, 3],
	['eu-west-2', 'Europe (London)', 'London', 51.51, -0.13, 3],
	['eu-west-3', 'Europe (Paris)', 'Paris', 48.86, 2.35, 3],
	['eu-central-1', 'Europe (Frankfurt)', 'Frankfurt', 50.11, 8.68, 3],
	['eu-central-2', 'Europe (Zurich)', 'Zurich', 47.37, 8.54, 3],
	['eu-south-1', 'Europe (Milan)', 'Milan', 45.46, 9.19, 3],
	['eu-south-2', 'Europe (Spain)', 'Zaragoza', 41.65, -0.88, 3],
	['eu-north-1', 'Europe (Stockholm)', 'Stockholm', 59.33, 18.07, 3],
	['eusc-de-east-1', 'AWS European Sovereign Cloud', 'Brandenburg', 52.41, 12.53, 3],
	['il-central-1', 'Israel (Tel Aviv)', 'Tel Aviv', 32.09, 34.78, 3],
	['me-south-1', 'Middle East (Bahrain)', 'Manama', 26.23, 50.59, 3],
	['me-central-1', 'Middle East (UAE)', 'Abu Dhabi', 24.45, 54.38, 3],
	['af-south-1', 'Africa (Cape Town)', 'Cape Town', -33.92, 18.42, 3],
	['ap-south-1', 'Asia Pacific (Mumbai)', 'Mumbai', 19.08, 72.88, 3],
	['ap-south-2', 'Asia Pacific (Hyderabad)', 'Hyderabad', 17.39, 78.49, 3],
	['ap-east-1', 'Asia Pacific (Hong Kong)', 'Hong Kong', 22.32, 114.17, 3],
	['ap-east-2', 'Asia Pacific (Taipei)', 'Taipei', 25.03, 121.57, 3],
	['ap-southeast-1', 'Asia Pacific (Singapore)', 'Singapore', 1.35, 103.82, 3],
	['ap-southeast-2', 'Asia Pacific (Sydney)', 'Sydney', -33.87, 151.21, 3],
	['ap-southeast-3', 'Asia Pacific (Jakarta)', 'Jakarta', -6.21, 106.85, 3],
	['ap-southeast-4', 'Asia Pacific (Melbourne)', 'Melbourne', -37.81, 144.96, 3],
	['ap-southeast-5', 'Asia Pacific (Malaysia)', 'Kuala Lumpur', 3.14, 101.69, 3],
	['ap-southeast-6', 'Asia Pacific (New Zealand)', 'Auckland', -36.85, 174.76, 3],
	['ap-southeast-7', 'Asia Pacific (Thailand)', 'Bangkok', 13.76, 100.5, 3],
	['ap-northeast-1', 'Asia Pacific (Tokyo)', 'Tokyo', 35.68, 139.69, 4],
	['ap-northeast-2', 'Asia Pacific (Seoul)', 'Seoul', 37.57, 126.98, 4],
	['ap-northeast-3', 'Asia Pacific (Osaka)', 'Osaka', 34.69, 135.5, 3],
	['cn-north-1', 'China (Beijing)', 'Beijing', 39.9, 116.41, 3],
	['cn-northwest-1', 'China (Ningxia)', 'Zhongwei', 37.51, 105.19, 3],
];

const AZURE: readonly Row[] = [
	['eastus', 'East US', 'Virginia', 37.37, -79.82, 3],
	['eastus2', 'East US 2', 'Virginia', 36.67, -78.39, 3],
	['centralus', 'Central US', 'Iowa', 41.59, -93.62, 3],
	['northcentralus', 'North Central US', 'Illinois', 41.88, -87.63, 0],
	['southcentralus', 'South Central US', 'Texas', 29.42, -98.49, 3],
	['westcentralus', 'West Central US', 'Wyoming', 41.14, -104.82, 0],
	['westus', 'West US', 'California', 37.78, -122.42, 0],
	['westus2', 'West US 2', 'Washington', 47.23, -119.85, 3],
	['westus3', 'West US 3', 'Phoenix', 33.45, -112.07, 3],
	['canadacentral', 'Canada Central', 'Toronto', 43.65, -79.38, 3],
	['canadaeast', 'Canada East', 'Québec City', 46.82, -71.22, 0],
	['mexicocentral', 'Mexico Central', 'Querétaro', 20.59, -100.39, 3],
	['brazilsouth', 'Brazil South', 'São Paulo State', -23.55, -46.63, 3],
	['brazilsoutheast', 'Brazil Southeast', 'Rio de Janeiro', -22.91, -43.17, 0],
	['chilecentral', 'Chile Central', 'Santiago', -33.45, -70.67, 3],
	['northeurope', 'North Europe', 'Dublin', 53.35, -6.26, 3],
	['westeurope', 'West Europe', 'Amsterdam', 52.37, 4.9, 3],
	['uksouth', 'UK South', 'London', 51.51, -0.13, 3],
	['ukwest', 'UK West', 'Cardiff', 51.48, -3.18, 0],
	['francecentral', 'France Central', 'Paris', 48.86, 2.35, 3],
	['francesouth', 'France South', 'Marseille', 43.3, 5.37, 0],
	['germanywestcentral', 'Germany West Central', 'Frankfurt', 50.11, 8.68, 3],
	['germanynorth', 'Germany North', 'Berlin', 52.52, 13.4, 0],
	['switzerlandnorth', 'Switzerland North', 'Zurich', 47.45, 8.56, 3],
	['switzerlandwest', 'Switzerland West', 'Geneva', 46.2, 6.14, 0],
	['norwayeast', 'Norway East', 'Oslo', 59.91, 10.75, 3],
	['norwaywest', 'Norway West', 'Stavanger', 58.97, 5.73, 0],
	['swedencentral', 'Sweden Central', 'Gävle', 60.67, 17.14, 3],
	['polandcentral', 'Poland Central', 'Warsaw', 52.23, 21.01, 3],
	['italynorth', 'Italy North', 'Milan', 45.46, 9.19, 3],
	['spaincentral', 'Spain Central', 'Madrid', 40.42, -3.7, 3],
	['austriaeast', 'Austria East', 'Vienna', 48.21, 16.37, 3],
	['belgiumcentral', 'Belgium Central', 'Brussels', 50.85, 4.35, 3],
	['denmarkeast', 'Denmark East', 'Copenhagen', 55.68, 12.57, 3],
	['israelcentral', 'Israel Central', 'Israel', 31.77, 35.21, 3],
	['qatarcentral', 'Qatar Central', 'Doha', 25.29, 51.53, 3],
	['uaenorth', 'UAE North', 'Dubai', 25.27, 55.3, 3],
	['uaecentral', 'UAE Central', 'Abu Dhabi', 24.47, 54.37, 0],
	['southafricanorth', 'South Africa North', 'Johannesburg', -26.2, 28.05, 3],
	['southafricawest', 'South Africa West', 'Cape Town', -33.92, 18.42, 0],
	['centralindia', 'Central India', 'Pune', 18.52, 73.86, 3],
	['southindia', 'South India', 'Chennai', 13.08, 80.27, 0],
	['westindia', 'West India', 'Mumbai', 19.08, 72.88, 0],
	['jioindiawest', 'Jio India West', 'Jamnagar', 22.47, 70.06, 0],
	['jioindiacentral', 'Jio India Central', 'Nagpur', 21.15, 79.09, 0],
	['eastasia', 'East Asia', 'Hong Kong', 22.27, 114.19, 3],
	['southeastasia', 'Southeast Asia', 'Singapore', 1.28, 103.83, 3],
	['indonesiacentral', 'Indonesia Central', 'Jakarta', -6.2, 106.85, 3],
	['malaysiawest', 'Malaysia West', 'Kuala Lumpur', 3.14, 101.69, 3],
	['japaneast', 'Japan East', 'Tokyo, Saitama', 35.68, 139.77, 3],
	['japanwest', 'Japan West', 'Osaka', 34.69, 135.5, 3],
	['koreacentral', 'Korea Central', 'Seoul', 37.57, 126.98, 3],
	['koreasouth', 'Korea South', 'Busan', 35.18, 129.08, 0],
	['australiaeast', 'Australia East', 'New South Wales', -33.86, 151.21, 3],
	['australiasoutheast', 'Australia Southeast', 'Victoria', -37.82, 144.97, 0],
	['australiacentral', 'Australia Central', 'Canberra', -35.31, 149.12, 0],
	['australiacentral2', 'Australia Central 2', 'Canberra', -35.35, 149.08, 0],
	['newzealandnorth', 'New Zealand North', 'Auckland', -36.85, 174.76, 3],
];

const GCP: readonly Row[] = [
	['us-central1', 'Iowa', 'Council Bluffs', 41.26, -95.86, 4],
	['us-east1', 'South Carolina', 'Moncks Corner', 33.2, -80.01, 3],
	['us-east4', 'Northern Virginia', 'Ashburn', 39.04, -77.49, 3],
	['us-east5', 'Columbus', 'Columbus', 39.96, -83.0, 3],
	['us-south1', 'Dallas', 'Dallas', 32.78, -96.8, 3],
	['us-west1', 'Oregon', 'The Dalles', 45.6, -121.18, 3],
	['us-west2', 'Los Angeles', 'Los Angeles', 34.05, -118.24, 3],
	['us-west3', 'Salt Lake City', 'Salt Lake City', 40.76, -111.89, 3],
	['us-west4', 'Las Vegas', 'Las Vegas', 36.17, -115.14, 3],
	['northamerica-northeast1', 'Montréal', 'Montréal', 45.5, -73.57, 3],
	['northamerica-northeast2', 'Toronto', 'Toronto', 43.65, -79.38, 3],
	['northamerica-south1', 'Querétaro', 'Querétaro', 20.59, -100.39, 3],
	['southamerica-east1', 'São Paulo', 'Osasco', -23.53, -46.79, 3],
	['southamerica-west1', 'Santiago', 'Santiago', -33.45, -70.67, 3],
	['europe-west1', 'Belgium', 'St. Ghislain', 50.45, 3.82, 3],
	['europe-west2', 'London', 'London', 51.51, -0.13, 3],
	['europe-west3', 'Frankfurt', 'Frankfurt', 50.11, 8.68, 3],
	['europe-west4', 'Netherlands', 'Eemshaven', 53.44, 6.83, 3],
	['europe-west6', 'Zurich', 'Zurich', 47.37, 8.54, 3],
	['europe-west8', 'Milan', 'Milan', 45.46, 9.19, 3],
	['europe-west9', 'Paris', 'Paris', 48.86, 2.35, 3],
	['europe-west10', 'Berlin', 'Berlin', 52.52, 13.4, 3],
	['europe-west12', 'Turin', 'Turin', 45.07, 7.69, 3],
	['europe-north1', 'Finland', 'Hamina', 60.57, 27.2, 3],
	['europe-north2', 'Stockholm', 'Stockholm', 59.33, 18.07, 3],
	['europe-central2', 'Warsaw', 'Warsaw', 52.23, 21.01, 3],
	['europe-southwest1', 'Madrid', 'Madrid', 40.42, -3.7, 3],
	['me-west1', 'Tel Aviv', 'Tel Aviv', 32.09, 34.78, 3],
	['me-central1', 'Doha', 'Doha', 25.29, 51.53, 3],
	['me-central2', 'Dammam', 'Dammam', 26.43, 50.1, 3],
	['africa-south1', 'Johannesburg', 'Johannesburg', -26.2, 28.05, 3],
	['asia-east1', 'Taiwan', 'Changhua County', 24.05, 120.52, 3],
	['asia-east2', 'Hong Kong', 'Hong Kong', 22.32, 114.17, 3],
	['asia-northeast1', 'Tokyo', 'Tokyo', 35.68, 139.69, 3],
	['asia-northeast2', 'Osaka', 'Osaka', 34.69, 135.5, 3],
	['asia-northeast3', 'Seoul', 'Seoul', 37.57, 126.98, 3],
	['asia-south1', 'Mumbai', 'Mumbai', 19.08, 72.88, 3],
	['asia-south2', 'Delhi', 'Delhi', 28.61, 77.21, 3],
	['asia-southeast1', 'Singapore', 'Jurong West', 1.34, 103.71, 3],
	['asia-southeast2', 'Jakarta', 'Jakarta', -6.21, 106.85, 3],
	['australia-southeast1', 'Sydney', 'Sydney', -33.87, 151.21, 3],
	['australia-southeast2', 'Melbourne', 'Melbourne', -37.81, 144.96, 3],
];

function table(provider: GlobeProvider, rows: readonly Row[]): CloudRegion[] {
	return rows.map(([code, name, city, lat, lng, zones]) => ({ provider, code, name, city, lat, lng, zones }));
}

export const CLOUD_REGIONS: readonly CloudRegion[] = [...table('aws', AWS), ...table('azure', AZURE), ...table('gcp', GCP)];

const key = (value: string) => value.trim().toLowerCase().replace(/[\s_]+/g, '');
const byProvider = new Map<GlobeProvider, Map<string, CloudRegion>>();
for (const region of CLOUD_REGIONS) {
	let map = byProvider.get(region.provider);
	if (!map) { map = new Map(); byProvider.set(region.provider, map); }
	map.set(key(region.code), region);
	// Azure display names ("UK South") collapse to the ARM name; Google and AWS names are not codes.
	if (region.provider === 'azure') { map.set(key(region.name), region); }
}

/** `aws_instance` → `aws`; Studio's `gcp` and Terraform's `google` both map to `gcp`. */
export function providerOf(value: string): GlobeProvider | undefined {
	const v = value.toLowerCase();
	if (v === 'aws' || v.startsWith('aws_')) { return 'aws'; }
	if (v === 'azure' || v === 'azurerm' || v.startsWith('azurerm_') || v.startsWith('azapi_') || v.startsWith('azuread_')) { return 'azure'; }
	if (v === 'gcp' || v === 'google' || v === 'google-beta' || v.startsWith('google_')) { return 'gcp'; }
	return undefined;
}

export interface ResolvedPlacement {
	readonly region: CloudRegion;
	/** Zone letter or number when the value named one (`a`, `2`). */
	readonly zone?: string;
}

/**
 * Resolves a stored region or zone to a known region. Returns undefined for empty values,
 * expressions, `global` and regions not in the table; the globe lists those separately rather
 * than guessing a place.
 */
export function resolveRegion(provider: GlobeProvider, value: string | undefined): ResolvedPlacement | undefined {
	if (!value) { return undefined; }
	const map = byProvider.get(provider);
	const k = key(value);
	if (!map || !k || k === 'global') { return undefined; }
	const direct = map.get(k);
	if (direct) { return { region: direct }; }
	if (provider === 'aws') {
		// us-east-1a, us-east-1-bos-1a (Local Zone) → us-east-1.
		const match = /^([a-z]{2}(?:-gov|sc)?-[a-z]+-\d)(?:-[a-z0-9-]+?)?([a-z])$/.exec(k);
		const region = match ? map.get(match[1]) : undefined;
		return region ? { region, zone: match![2] } : undefined;
	}
	if (provider === 'gcp') {
		const match = /^([a-z]+-[a-z]+\d+)-([a-z])$/.exec(k);
		const region = match ? map.get(match[1]) : undefined;
		return region ? { region, zone: match![2] } : undefined;
	}
	return undefined;
}

/** Zone label as each provider writes it: `us-east-1a`, `europe-west2-b`, Azure "Zone 2". */
export function zoneLabel(region: CloudRegion, zone: string): string {
	if (region.provider === 'azure') { return 'Zone ' + zone; }
	return region.provider === 'gcp' ? region.code + '-' + zone : region.code + zone;
}

/**
 * Normalises a zone value from a resource (`availability_zone = "eu-west-2b"`, Azure `zone = "2"`
 * or `zones = ["1"]`, Google `zone = "europe-west2-b"`) to its letter or number in `region`.
 */
export function zoneOf(region: CloudRegion, value: string | undefined): string | undefined {
	if (!value) { return undefined; }
	const v = value.trim().toLowerCase().replace(/^\[\s*"?|"?\s*\]$/g, '').split(/"?\s*,\s*"?/)[0]?.replace(/"/g, '') ?? '';
	if (!v) { return undefined; }
	if (region.provider === 'azure') { return /^[1-9]$/.test(v) ? v : undefined; }
	const resolved = resolveRegion(region.provider, v);
	return resolved?.region === region ? resolved.zone : /^[a-f]$/.test(v) ? v : undefined;
}

export function regionsFor(provider: GlobeProvider): readonly CloudRegion[] {
	return CLOUD_REGIONS.filter(region => region.provider === provider);
}
