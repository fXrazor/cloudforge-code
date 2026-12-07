/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * Provider upgrade check: what changes for CloudForge forms between two provider-form snapshots.
 *
 *   node scripts/provider-schema-diff.ts --old assets/provider-forms/azurerm/resources.json --new <new resources.json> [--out report.md]
 *
 * Reads only the two files. Lists new and removed resource types, and per type: new required arguments and
 * blocks (users must fill them), arguments that became required, removed or now read-only arguments
 * (saved projects that set them stop validating), and type changes. Run Form Build Terraform after this.
 */
import fs from 'node:fs';
import { schemaChanges, changeReport, type SchemaSnapshot } from '../src/providerSchemaDiff.ts';

const args = process.argv.slice(2);
const option = (name: string) => { const index = args.indexOf('--' + name); return index >= 0 ? args[index + 1] : undefined; };
const before = option('old'); const after = option('new');
if (!before || !after) { console.error('usage: node scripts/provider-schema-diff.ts --old <resources.json> --new <resources.json> [--out report.md]'); process.exit(2); }
const read = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8')) as SchemaSnapshot;
const report = changeReport(schemaChanges(read(before), read(after)));
const out = option('out');
if (out) { fs.writeFileSync(out, report); console.log('report: ' + out); } else { console.log(report); }
