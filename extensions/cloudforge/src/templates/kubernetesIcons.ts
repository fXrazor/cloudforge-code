/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Only vendored Kubernetes resource artwork. Unsupported kinds use the provider
// mark, never a similar-looking resource or a path derived from untrusted HCL.
export const kubernetesMark = 'icon-library/thesvg/kubernetes.svg';

const resources = new Set([
	'clusterrole', 'clusterrolebinding', 'configmap', 'cronjob', 'customresourcedefinition',
	'daemonset', 'deployment', 'endpoints', 'horizontalpodautoscaler', 'ingress', 'job',
	'limitrange', 'namespace', 'networkpolicy', 'persistentvolume', 'persistentvolumeclaim',
	'pod', 'podsecuritypolicy', 'replicaset', 'resourcequota', 'role', 'rolebinding',
	'secret', 'service', 'serviceaccount', 'statefulset', 'storageclass',
]);

export function kubernetesIcon(type: string): string | undefined {
	if (!type.startsWith('kubernetes_')) { return undefined; }
	const kind = type.slice('kubernetes_'.length).replace(/_v\d+(?:(?:alpha|beta)\d+)?$/, '').replaceAll('_', '');
	return resources.has(kind) ? 'icon-library/thesvg/k8s-' + kind + '.svg' : kubernetesMark;
}
