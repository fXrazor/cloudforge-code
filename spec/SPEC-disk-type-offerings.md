# Spec Delta: Disk-Type Live Offerings (AWS EBS + GCP PD) — V1

Status: proposed — backend implementation requires its own worktree in `fXrazor/cloudforge-backend` (cross-repo rule, AGENTS.md); Studio side gated on protocol addition below.
Base: `SPEC-catalogue-audit-fixes.md` deferred item I (partial), audit §7.6.

## Objective
Replace free-text disk/volume type entry with live provider-backed pickers, mirroring the existing CF-SDK offerings pattern (protocol rows `listAwsInstanceTypes` / `listGcpMachineTypes` in `cloudforge-service-v1.md`): validated params fail-closed, CLI jail (Job Object, allowlisted env, 25s, stdout cap, buffer zeroing), dedupe+sort+cap, status enum, no raw stderr/identifiers returned.

## New protocol methods (additive to protocol 1)

| Method | Params | CLI (inside jail) | Response |
|---|---|---|---|
| `listAwsVolumeTypes` | `{ workspaceId, region, profile? }` | `aws ec2 describe-volume-types --region <region> --query ... --output json --no-cli-pager` | `{ status, detail?, region, refreshedAt, volumeTypes: [{ name, maxIops?, maxThroughputMbS?, maxVolumeSizeGib? }], truncated }` cap 100 |
| `listGcpDiskTypes` | `{ workspaceId, location, projectId? }` | `gcloud compute disk-types list --filter=zone:<location or region> --format=json(...) --quiet` | `{ status, detail?, location, refreshedAt, diskTypes: [{ name, defaultSizeGb?, maximumSizeGb?, description? }], truncated }` cap 100 |

Validation identical to `listAwsInstanceTypes` (region) / `listGcpMachineTypes` (location+projectId). Errors: `INVALID_PARAMS`, `INVALID_STATE`, `SCOPE_DENIED`, `WORKSPACE_UNAVAILABLE` (same set).

## Studio side (this repo, after protocol lands)

1. `webviewBridge.ts`: `HostAwsVolumeTypesPayload`, `HostGcpDiskTypesPayload` + request/response message types mirroring instance-types/machine-types.
2. `App.tsx`: per-region/location cache state + request callbacks (`requestAwsVolumeTypes(region)`, `requestGcpDiskTypes(location)`), wired like `awsInstanceTypesByRegion`.
3. Pure helpers next to `awsOfferings.ts`/`gcpOfferings.ts`: status notices + filter functions (unit-tested with fixture payloads, no network).
4. `ResourceFields.tsx` handlers:
   - `aws_ebs_volume.type` and `ebs_block_device.*.volume_type` / `root_block_device.volume_type` on `aws_instance` — live list panel, manual entry always allowed.
   - `google_compute_disk.type` and `google_compute_instance_template.disk.disk_type` — same pattern, keyed by zone/region.
5. Curated catalogue: descriptions already say "allowed values come from the provider" — no enum changes needed.

## Boundaries
- Always: parsers unit-tested with fixture JSON (pattern: `parse_aws_instance_types_json` tests in credentials.rs); payloads capped; secrets never returned.
- Ask first: protocol version bump (additive methods should not need one, per CF-SDK precedent).
- Never: call cloud CLIs outside the jail; block manual entry when live data is unavailable (offline authoring stays first-class).

## Success criteria
1. Backend: parser unit tests pass; `cargo test` in the service worktree green.
2. Studio: `pnpm test` + `pnpm check` green; pickers show fixture/live lists and degrade to free text offline.
3. Protocol doc gains two rows in the CF-SDK table style.
