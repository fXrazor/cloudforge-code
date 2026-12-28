/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Which argument names hold a secret. Shared by the Studio and the extension host.

const NON_SENSITIVE_PROPERTY = /(?:^(?:enable|disable|max|min|overlap)[_ ]|[_ ](?:enabled|disabled|ttl|id|ids|arn|arns|arn_list|type|version|length|age|days|hours|time|validity|count|size|prevention)$|(?:^|[_ ])public[_ ]?key(?:$|[_ ]))/i;
const SENSITIVE_PROPERTY = /(?:password|passwd|secret|token|private[_ ]?key|access[_ ]?key|api[_ ]?key|connection[_ ]?string|sas[_ ]|passphrase|shared[_ ]?key|raw[_ ]?key|custom[_ ]?data)/i;
/** True for names such as admin_password; `declared` is what the provider schema says. */
export const isSensitiveProperty = (name: string, declared = false): boolean => declared || (!NON_SENSITIVE_PROPERTY.test(name) && SENSITIVE_PROPERTY.test(name));
