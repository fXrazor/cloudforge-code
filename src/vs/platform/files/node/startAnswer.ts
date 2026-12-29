/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { promises } from 'fs';
import { raceTimeout } from '../../../base/common/async.js';
import { URI } from '../../../base/common/uri.js';
import { DriveProbe, driveProbe } from '../common/driveProbe.js';

/** Long enough for a sleeping hard disk to spin up. The first window waits for this at most once per drive. */
const START_LIMIT_MS = 10_000;

const local = { stat: (resource: URI) => promises.stat(resource.fsPath) };

/**
 * Runs `task`, which reads `resource`, while the application starts. Returns `undefined` when the drive or the file does
 * not answer in time, so that one bad drive or a cloud file that cannot be downloaded does not keep every window closed.
 *
 * A file on a network computer has no limit once that computer answers, because opening it can ask the person a question.
 */
export async function answerAtStart<T>(resource: URI, task: () => Promise<T>, limitMs = START_LIMIT_MS, probe: DriveProbe = driveProbe, files: Parameters<DriveProbe['answers']>[0] = local): Promise<{ readonly value: T } | undefined> {
	if (!await probe.answers(files, resource, limitMs)) {
		return undefined;
	}
	const answer = task().then(value => ({ value }));
	return resource.authority ? answer : raceTimeout(answer, limitMs);
}
