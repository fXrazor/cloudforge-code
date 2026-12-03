// Help metadata fields on AttrDef — TDD test for A1
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AttrDef } from './types.ts';

test('AttrDef accepts all help metadata fields', () => {
  const attr: AttrDef = {
    name: 'region',
    type: 'string',
    required: true,
    description: 'Azure region for the resource',
    // New help metadata fields per SPEC-editable-forms-expansion.md A1
    placeholder: 'uksouth',
    helpUrl: 'https://registry.terraform.io/providers/hashicorp/azurerm/latest/docs/resources/resource_group#location',
    tutorialUrl: 'https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/region-zone',
    riskGuidance: 'Changing region may recreate the resource group.',
    provider: 'azurerm',
    versionApplicability: '>=5.0.0',
    sensitivity: 'low',
    sourceProvenance: 'catalogue',
    verificationDate: '2026-12-02',
    // Existing fields still work
    default: 'uksouth',
    options: ['uksouth', 'ukwest', 'westeurope', 'northeurope'],
    sensitive: false,
    deprecated: false,
    cidr: false,
  };

  // Verify all new fields are present and correctly typed
  assert.equal(attr.placeholder, 'uksouth');
  assert.equal(attr.helpUrl, 'https://registry.terraform.io/providers/hashicorp/azurerm/latest/docs/resources/resource_group#location');
  assert.equal(attr.tutorialUrl, 'https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/region-zone');
  assert.equal(attr.riskGuidance, 'Changing region may recreate the resource group.');
  assert.equal(attr.provider, 'azurerm');
  assert.equal(attr.versionApplicability, '>=5.0.0');
  assert.equal(attr.sensitivity, 'low');
  assert.equal(attr.sourceProvenance, 'catalogue');
  assert.equal(attr.verificationDate, '2026-12-02');

  // Existing fields still work
  assert.equal(attr.type, 'string');
  assert.equal(attr.description, 'Azure region for the resource');
  assert.equal(attr.default, 'uksouth');
  assert.deepEqual(attr.options, ['uksouth', 'ukwest', 'westeurope', 'northeurope']);
  assert.equal(attr.sensitive, false);
  assert.equal(attr.deprecated, false);
  assert.equal(attr.cidr, false);
});

test('AttrDef help metadata fields are optional', () => {
  // Minimal AttrDef with only required fields should still work
  const attr: AttrDef = {
    name: 'name',
    type: 'string',
    required: true,
    description: 'Resource name',
  };

  assert.equal(attr.name, 'name');
  assert.equal(attr.type, 'string');
  assert.equal(attr.required, true);
  assert.equal(attr.description, 'Resource name');
  // New fields are optional
  assert.equal(attr.placeholder, undefined);
  assert.equal(attr.helpUrl, undefined);
  assert.equal(attr.tutorialUrl, undefined);
  assert.equal(attr.riskGuidance, undefined);
  assert.equal(attr.provider, undefined);
  assert.equal(attr.versionApplicability, undefined);
  assert.equal(attr.sensitivity, undefined);
  assert.equal(attr.sourceProvenance, undefined);
  assert.equal(attr.verificationDate, undefined);
});

test('AttrDef sensitivity accepts expected values', () => {
  const attrLow: AttrDef = { name: 'a', type: 'string', description: '', sensitivity: 'low' };
  const attrMedium: AttrDef = { name: 'b', type: 'string', description: '', sensitivity: 'medium' };
  const attrHigh: AttrDef = { name: 'c', type: 'string', description: '', sensitivity: 'high' };

  assert.equal(attrLow.sensitivity, 'low');
  assert.equal(attrMedium.sensitivity, 'medium');
  assert.equal(attrHigh.sensitivity, 'high');
});

test('AttrDef sourceProvenance accepts expected values', () => {
  const attrCatalogue: AttrDef = { name: 'a', type: 'string', description: '', sourceProvenance: 'catalogue' };
  const attrCurated: AttrDef = { name: 'b', type: 'string', description: '', sourceProvenance: 'curated' };
  const attrImported: AttrDef = { name: 'c', type: 'string', description: '', sourceProvenance: 'imported' };
  const attrGenerated: AttrDef = { name: 'd', type: 'string', description: '', sourceProvenance: 'generated' };

  assert.equal(attrCatalogue.sourceProvenance, 'catalogue');
  assert.equal(attrCurated.sourceProvenance, 'curated');
  assert.equal(attrImported.sourceProvenance, 'imported');
  assert.equal(attrGenerated.sourceProvenance, 'generated');
});