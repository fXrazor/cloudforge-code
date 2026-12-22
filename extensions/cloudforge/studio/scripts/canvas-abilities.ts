/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Writes the map of canvas edits for the agent tools: node scripts/canvas-abilities.ts ../../../../cloudforge-agent/packages/cloudforge-context/src/canvas-abilities.json
import { writeFileSync } from 'node:fs';
import { abilityGraph } from '../src/canvasAbilities.ts';

const file = process.argv[2]; if (!file) { console.error('usage: node scripts/canvas-abilities.ts <file.json>'); process.exit(2); }
writeFileSync(file, JSON.stringify(abilityGraph(), null, 2) + '\n');
