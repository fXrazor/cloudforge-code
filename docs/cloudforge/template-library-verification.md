# Template Library verification

Audited the 30 registered built-in templates and 30 official catalogue packages using Terraform 1.15.8 on Windows x64.

- Desktop Studio: `46270373b1726c15ac4ec7fef312cb8370cfff8f`.
- Built-in templates: CloudForge Backend `7c8446ce9b2392e6bcbdcf4a484b41c810496038`.
- Official catalogue: CloudForge Templates `4327f901f7a986b7c0c4e58383adf012c898f16a`.

Terraform formatting, provider initialization with the backend disabled, and provider schema validation passed for all 60 configurations. The library contains 1,582 resource declarations across 360 distinct resource types. The official package checker passed all 30 packages.

A Studio model fixture scanned the HCL declarations, applied each package layout, serialized the saved view and reopened it. All 979 declared parent relationships survived both projections. All declared layout addresses matched resource declarations, and Studio detected no sibling overlaps or out-of-bounds children in these fixtures.

All 60 templates have a README. The table counts Terraform variables missing a description in the package parameter schema and variables whose exact names do not appear in the README. A README may refer readers to the wizard and parameter schema, so the latter count measures standalone documentation coverage.

| Source | Template | Resources | Parents | Inputs missing schema description | Inputs unnamed in README |
| --- | --- | ---: | ---: | ---: | ---: |
| built-in | azure-basic-vnet | 6 | 5 | 0 | 3 |
| built-in | aws-two-tier-vpc | 9 | 8 | 0 | 2 |
| built-in | azure-linux-vm | 8 | 7 | 0 | 3 |
| built-in | azure-static-website | 8 | 7 | 0 | 2 |
| built-in | aws-static-website | 5 | 3 | 0 | 1 |
| built-in | aws-serverless-api | 10 | 5 | 0 | 2 |
| built-in | gcp-custom-vpc | 4 | 3 | 0 | 2 |
| built-in | gcp-cloud-run-service | 4 | 1 | 0 | 2 |
| built-in | kubernetes-app-namespace | 5 | 4 | 0 | 0 |
| built-in | kubernetes-web-app | 5 | 0 | 0 | 3 |
| built-in | azure-zone-redundant-web-app | 34 | 33 | 0 | 5 |
| built-in | azure-app-service-private | 28 | 27 | 0 | 3 |
| built-in | azure-aks-cluster | 20 | 19 | 0 | 4 |
| built-in | aws-three-tier-web-app | 38 | 35 | 0 | 6 |
| built-in | aws-eks | 22 | 16 | 0 | 4 |
| built-in | aws-event-driven-pipeline | 17 | 8 | 0 | 5 |
| built-in | gcp-regional-web-app | 22 | 19 | 0 | 4 |
| built-in | gcp-gke-private | 12 | 7 | 0 | 5 |
| built-in | gcp-cloud-run-with-sql | 19 | 13 | 0 | 5 |
| built-in | kubernetes-multi-team-namespaces | 12 | 9 | 0 | 6 |
| built-in | azure-hub-spoke | 52 | 49 | 0 | 12 |
| built-in | azure-aks-baseline | 72 | 69 | 0 | 15 |
| built-in | azure-virtual-wan | 45 | 42 | 0 | 12 |
| built-in | azure-multi-region-web-app | 61 | 58 | 0 | 5 |
| built-in | azure-management-groups | 45 | 40 | 4 | 10 |
| built-in | aws-transit-gateway-landing-zone | 74 | 65 | 0 | 5 |
| built-in | aws-multi-account-baseline | 42 | 31 | 0 | 5 |
| built-in | aws-multi-region-active-passive | 89 | 80 | 0 | 7 |
| built-in | gcp-shared-vpc-foundation | 44 | 36 | 2 | 10 |
| built-in | gcp-multi-region-web-app | 56 | 37 | 0 | 7 |
| official | data-lake-analytics | 18 | 0 | 0 | 4 |
| official | ecr-repository | 4 | 0 | 0 | 5 |
| official | ecs-fargate-service | 29 | 13 | 0 | 8 |
| official | organisation-guardrails | 52 | 0 | 0 | 10 |
| official | secure-s3-bucket | 9 | 0 | 0 | 3 |
| official | serverless-web-app | 23 | 0 | 0 | 5 |
| official | sns-sqs-fanout | 6 | 0 | 0 | 4 |
| official | ssm-managed-instance | 10 | 6 | 0 | 4 |
| official | transit-gateway-hub | 55 | 22 | 0 | 7 |
| official | vpc-lattice-services | 53 | 12 | 0 | 9 |
| official | app-gateway-waf-hub | 45 | 37 | 0 | 13 |
| official | container-app | 4 | 3 | 0 | 5 |
| official | container-apps-private | 25 | 20 | 0 | 7 |
| official | cosmos-web-api | 17 | 14 | 0 | 6 |
| official | function-app | 8 | 5 | 0 | 4 |
| official | hub-spoke-private-dns | 48 | 41 | 0 | 12 |
| official | key-vault | 5 | 2 | 0 | 4 |
| official | landing-zone-hierarchy | 44 | 7 | 0 | 15 |
| official | sentinel-soc | 44 | 9 | 0 | 10 |
| official | service-bus-functions | 17 | 10 | 0 | 6 |
| official | bigquery-streaming | 15 | 0 | 0 | 6 |
| official | central-logging | 48 | 0 | 0 | 9 |
| official | cloud-run-redis | 15 | 4 | 0 | 7 |
| official | ncc-hub-spoke | 40 | 12 | 0 | 10 |
| official | pubsub-messaging | 8 | 0 | 0 | 4 |
| official | storage-bucket | 2 | 0 | 0 | 4 |
| official | vpc-service-controls | 43 | 5 | 0 | 13 |
| official | blue-green-release | 12 | 11 | 0 | 6 |
| official | scheduled-job | 3 | 0 | 0 | 3 |
| official | stateful-postgres | 12 | 10 | 0 | 5 |

59 READMEs omit at least one exact input name. 2 templates have at least one input without a description in the parameter schema.

Checks used `terraform fmt -check -diff`, `terraform init -backend=false -input=false`, and `terraform validate -json` in disposable copies. This checks provider resource and argument types for resolved provider versions. It does not establish deployability for every input, cloud permission, or provider version. The Studio layout fixture checks the model, not the packaged Windows renderer.

## Parameter documentation gaps

- azure-management-groups: `connectivity_subscription_id`, `identity_subscription_id`, `management_subscription_id`, `workloads_subscription_id`
- gcp-shared-vpc-foundation: `vpn_psk_a`, `vpn_psk_b`
