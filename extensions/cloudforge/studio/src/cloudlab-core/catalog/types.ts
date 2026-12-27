// Resource catalogue contracts.
// A catalogue entry is an infrastructure definition, not a picture: it names the real
// Terraform type, the arguments the provider accepts (checked against the local provider
// repositories by scripts/verify-catalog.mjs), what it exports, where it may be placed and
// which settings it inherits from the container it is dropped into.

export type ProviderId = "azurerm" | "azuread" | "aws" | "google" | "kubernetes";

export type AttrType =
  | "string"
  | "number"
  | "bool"
  | "list"
  | "map"
  | "json"
  | "block";

export interface AttrDef {
  /** Exact imported literal shape and member access; absent in inferred documentation. */
  literalShape?: import('../../../../src/canvas/literalSchema.ts').LiteralShape;
  readOnly?: boolean;
  minItems?: number;
  maxItems?: number;
  name: string;
  type: AttrType;
  required?: boolean;
  description: string;
  default?: unknown;
  /** Allowed values (rendered as a select). */
  options?: string[];
  /** Values to offer where the provider may take others as well. */
  suggestions?: string[];
  /** The provider takes a listed value in upper or lower case. */
  anyCase?: boolean;
  /** Limits of a number, and of the number of characters in a text. */
  min?: number;
  max?: number;
  length?: readonly [number, number];
  /** Resource types this argument may point at (makes relationship lines). */
  refTypes?: string[];
  /** refTypes guessed from the argument name rather than curated (see referenceInference.ts). */
  refInferred?: boolean;
  /** Which exported attribute of the referenced resource is used (default "id"). */
  refAttr?: string;
  /** Value is a CIDR (or list of CIDRs) and gets network validation. */
  cidr?: boolean;
  /** Never written as a literal: always generated as a sensitive variable. */
  sensitive?: boolean;
  /** For blocks: the nested arguments. */
  children?: AttrDef[];
  /** For blocks: can be repeated (rendered as a list of blocks). */
  repeat?: boolean;
  /** Placeholder shown in the form. */
  placeholder?: string;
  /** Value shape the provider checks in code (learnt from validate): an Azure resource id, an AWS ARN or a Google IAM member. */
  format?: 'arm-id' | 'arn' | 'iam-member';
  /** A value the provider accepts, e.g. the resource id example from its validator. */
  example?: string;
  /** Allowed values for each item of a list argument (learnt from validate). */
  itemOptions?: string[];
  /** The provider documentation marks this argument deprecated. */
  deprecated?: boolean;
  /** Write-only (ephemeral) argument: sent on apply and never persisted in Terraform state. */
  writeOnly?: boolean;
  /** Optional argument with a provider-assigned default when omitted (optional + computed). */
  optionalComputed?: boolean;
  /** Help metadata fields — SPEC-editable-forms-expansion.md A1 */
  /** Link to provider documentation for this argument. */
  helpUrl?: string;
  /** Link to a tutorial or learning resource for this argument. */
  tutorialUrl?: string;
  /** Plain-language warning about infrastructure consequences of changing this value. */
  riskGuidance?: string;
  /** Provider this argument belongs to (for cross-provider catalogues). */
  provider?: ProviderId;
  /** Version constraint where this argument exists (e.g., ">=5.0.0"). */
  versionApplicability?: string;
  /** Sensitivity classification: "low" | "medium" | "high". */
  sensitivity?: 'low' | 'medium' | 'high';
  /** Origin of this attribute definition. */
  sourceProvenance?: 'catalogue' | 'curated' | 'imported' | 'generated';
  /** ISO date when this metadata was last verified against provider docs. */
  verificationDate?: string;
}

/** Container inheritance: a child placed inside `fromType` gets `attr = ref(container).fromAttr`. */
export interface InheritRule {
  attr: string;
  fromType: string;
  fromAttr: string;
}

export interface ResourceDef {
  /** Version of a captured executable schema, independent of the documentation catalogue version. */
  schemaVersion?: string;
  /** Terraform resource type, also the catalogue id. */
  type: string;
  provider: ProviderId;
  service: string;
  category: string;
  displayName: string;
  /** Path under /icons/ (public folder). */
  icon: string;
  /** Can hold other nodes. */
  container?: boolean;
  /** Container types this resource may be placed in. Empty = top level only. */
  parents: string[];
  attributes: AttrDef[];
  exported: string[];
  inherit: InheritRule[];
  /** Arguments used when the node is switched to a data source. Absent = no data source. */
  dataArgs?: string[];
  /** Extra words for search. */
  aliases?: string[];
  /** Plain-language explanation for learning mode. */
  learn: string;
  /** Path of the provider documentation page inside the local provider repository. */
  docPath: string;
  /**
   * Built by scripts/build-provider-index.ts from the provider documentation (argument types
   * inferred) rather than written and reviewed by hand.
   */
  generated?: boolean;
  /** How the icon was chosen for a generated entry: by resource name, by service, or generic. */
  iconMatch?: "type" | "service" | "generic";
}

export interface ModuleInput {
  name: string;
  type: string;
  required?: boolean;
  description: string;
  default?: unknown;
}

export interface ModuleDef {
  id: string;
  provider: ProviderId;
  displayName: string;
  source: string;
  version: string;
  icon: string;
  inputs: ModuleInput[];
  outputs: string[];
  learn: string;
}

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  source: string;
  /** Default constraint; the project can change it. */
  defaultConstraint: string;
  /** Version the catalogue's arguments were checked against (local repository tag). */
  verifiedAgainst: string;
  repo: string;
  docsDir: string;
}

export type Limits = Pick<AttrDef, 'min' | 'max' | 'length' | 'anyCase'>;
/** The limits of a value, to carry from one form definition to the next. */
export const limits = (from: Limits | undefined): Limits => ({ ...(from?.min !== undefined ? { min: from.min } : {}), ...(from?.max !== undefined ? { max: from.max } : {}), ...(from?.length ? { length: from.length } : {}), ...(from?.anyCase ? { anyCase: true } : {}) });
