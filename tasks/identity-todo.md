# Identity task checks

Each row depends on the preceding slice. Run adjacent Node or Rust tests and the checks in the capability map. Verify combined behavior after rows 2, 4 and 6.

- [x] 1. Provider selection in catalogue, schema adapter and generator. Test mixed, lookup-only, alias and AzureRM-only fixtures.
- [x] 2. Identity view in ResourceCatalogue and App. Test search, scope and shared definitions.
- [x] 3. Typed relationships in Studio model and inspector. Test bad principal kinds, attachment rules and undo.
- [x] 4. Projection, export and review. Check Terraform and OpenTofu requirements and stale or incomplete identity operations.
- [x] 5. Rust read-only discovery and guarded desktop wiring. Test mock results, errors, scope and redaction.
- [x] 6. Federation templates and trust validation. Test claim restrictions, templates and regression suites.

## Evidence and remaining integration checks

The six rows track implementation and local checks. See both handoffs for the paired revisions, tests and scope. Live IAM permissions and the installed desktop are unverified. Retest with the separate deployment safety work before claiming end-to-end verification of tenant, state or approval enforcement. No live infrastructure changes were made.
