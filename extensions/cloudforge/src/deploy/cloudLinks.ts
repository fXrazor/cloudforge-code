/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * The page of a resource in its cloud portal, and the log there that says who changed it. Built only
 * from an id that the service read from the state; the person opens it in their own browser and signs
 * in there. CloudForge itself asks the portal nothing.
 */

export type CloudPageKind = 'resource' | 'activity';

const arn = /^arn:aws[\w-]*:[\w-]+:([\w-]*):\d*:(?:.*[/:])?([^/:]+)$/;
const googleResource = /^(?:https:\/\/www\.googleapis\.com\/\w+\/\w+\/)?(projects\/([^/]+)\/.+)$/;

/** `undefined` when the id says too little for that page. */
export function cloudPage(cloudId: string, kind: CloudPageKind, region?: string): string | undefined {
	if (/^\/subscriptions\/[\w-]+\//.test(cloudId)) {
		return 'https://portal.azure.com/#resource' + cloudId.split('/').map(encodeURIComponent).join('/') + (kind === 'activity' ? '/eventlogs' : '');
	}
	const aws = arn.exec(cloudId);
	if (aws) {
		if (kind === 'resource') { return 'https://console.aws.amazon.com/go/view?arn=' + encodeURIComponent(cloudId); }
		// Buckets and roles have no region in their ARN.
		const place = aws[1] || region;
		return place && /^[a-z]{2}(?:-[a-z]+)+-\d$/.test(place) ? `https://${place}.console.aws.amazon.com/cloudtrailv2/home?region=${place}#/events?ResourceName=${encodeURIComponent(aws[2])}` : undefined;
	}
	const google = googleResource.exec(cloudId);
	// Google has no address that opens any kind of resource.
	if (!google || kind === 'resource') { return undefined; }
	const query = `logName:"cloudaudit.googleapis.com"\nprotoPayload.resourceName:"${google[1].replaceAll('"', '')}"`;
	return `https://console.cloud.google.com/logs/query;query=${encodeURIComponent(query)}?project=${encodeURIComponent(google[2])}`;
}

export const cloudPortalName = (cloudId: string): string => cloudId.startsWith('arn:') ? 'AWS console' : cloudId.startsWith('/subscriptions/') ? 'Azure portal' : 'Google Cloud console';
