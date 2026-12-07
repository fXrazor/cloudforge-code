# Capability Map: Cloud Cost Graph

**Initiative:** CF-FINOPS-GRAPH-001, version 0.1.0.
**Status:** Capability boundaries and build order approved by the project owner on 1 December 2026. Module specifications and implementation are not approved.

## Objective

Provide architecture-linked cost estimates and actual account-reported costs for AWS, Azure, and Google Cloud, while keeping modeled estimates distinct from observed billing data. Link either view to architecture resources only when the source data supports a defensible match.

## Modules

| Module id | Responsibility | Depends on |
|---|---|---|
| `cost-data-contracts` | Define distinct estimate and observed-cost records with currency, units, effective/usage periods, source provenance, freshness, and resource-match confidence. | — |
| `provider-price-catalogs` | Adapt provider pricing catalog data into the shared price representation: AWS Price List Query API, Azure Retail Prices API, and Google Cloud Billing Catalog API. | `cost-data-contracts` |
| `architecture-cost-estimates` | Match architecture resource configuration to provider SKUs and calculate estimates only from explicit usage assumptions. | `cost-data-contracts`, `provider-price-catalogs` |
| `billing-observed-costs` | Read-only ingestion of actual account cost/usage data from AWS Cost Explorer, Azure Cost Management Query, and Google Cloud Billing export data. | `cost-data-contracts` |
| `cost-graph` | Present estimated and observed costs as separate, attributable views and show resource links only when matching evidence supports them. | `architecture-cost-estimates`, `billing-observed-costs` |

**Build order:** `cost-data-contracts` → `provider-price-catalogs` and `billing-observed-costs` (parallel) → `architecture-cost-estimates` → `cost-graph`.

## Boundaries and source semantics

- The AWS `GetProducts`, Azure Retail Prices, and Google Cloud Billing Catalog APIs provide product/SKU pricing data; they do not report the user's actual billed usage. Google account-specific billing data is available through billing exports such as BigQuery, not the public catalog endpoint.
- An estimate must retain its assumptions and price source. An observed billing record must retain its source scope and usage period. Neither may be presented as the other.
- Resource-level attribution is not guaranteed by provider billing APIs. Unmatched or ambiguous costs remain unattributed instead of being assigned by name or visual proximity.
- Studio owns the graph and editing UX. Backend owns guarded service operations and sensitive cloud-data access. The V1 design reuses an existing per-project Cloud Account only after explicit user consent and confirmation of read-only billing access; it must not broaden deployment permissions or silently reuse credentials. Google Cloud still requires a billing export to BigQuery. The exact authorization and protocol details remain for the relevant module specs; no new service API is approved by this map.

## Evidence

- [AWS Price List `GetProducts`](https://docs.aws.amazon.com/aws-cost-management/latest/APIReference/API_pricing_GetProducts.html) returns product metadata and price information.
- [Azure Retail Prices API](https://learn.microsoft.com/en-us/rest/api/cost-management/retail-prices/azure-retail-prices) returns retail rates.
- [Google Cloud Billing Catalog API](https://cloud.google.com/billing/v1/how-tos/catalog-api) lists public SKUs and pricing; [Billing export to BigQuery](https://cloud.google.com/billing/docs/how-to/export-data-bigquery) provides account cost/usage exports.
- [AWS Cost Explorer `GetCostAndUsage`](https://docs.aws.amazon.com/aws-cost-management/latest/APIReference/API_GetCostAndUsage.html) retrieves account cost and usage metrics.
- [Azure Cost Management Query - Usage](https://learn.microsoft.com/en-us/rest/api/cost-management/query/usage) queries cost-management usage data at an authorized scope.
- Current CloudForge source has a graph `costCategory` but no computed estimate, and the resource details view says that a pricing service is not connected. Existing per-project Cloud Accounts are not yet a billing-data ingestion contract.

## Next gate

Write and review each module specification in dependency order, beginning with `cost-data-contracts`. Do not create implementation plans, change the protocol, or modify product code until the relevant module specification is approved.
