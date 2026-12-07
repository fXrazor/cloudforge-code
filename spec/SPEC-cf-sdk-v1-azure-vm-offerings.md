# SPEC: CF-SDK-001 V1 — Azure Live VM Offerings (`listAzureVmSizes`)

**Status:** Approved by owner for V1 implementation (6 December 2026).  
**Scope:** First vertical slice of `CF-SDK-001` — live Azure VM SKUs and availability zones for a selected region on Windows, preserving full offline/manual authoring.

## 1. Gates B–E Decisions (V1 Scope)

| Gate | V1 Decision |
|---|---|
| **B — SDK & Authentication** | Reuse the existing signed-in Azure CLI (`az`) on Windows inside the hardened Rust subprocess jail (`find_cli("azure")`, `ensure_outside` workspace root, Windows `JobObject`, `CREATE_NO_WINDOW`, allowlisted environment, `25s` timeout, zero new Cargo dependencies). No automatic login or browser popup during passive editing. |
| **C — Data Model & IPC** | Additive JSON-RPC v1 method `listAzureVmSizes({ workspaceId, location, subscriptionId? })` returning `{ status, detail?, location, refreshedAt, skus[], truncated }`. Allowlisted and strictly validated in Electron-main (`cloudForgeServiceChannel.ts`). On-demand `requestAzureVmSizes` / `azureVmSizes` webview messages (mirroring `requestModule`). |
| **D — Resource UX** | Explicit user-initiated **Load live SKUs** / **Refresh** action on `azurerm_linux_virtual_machine` and `azurerm_windows_virtual_machine` inside `ResourceFields.tsx`. Searchable SKU picker displaying vCPUs, memory, zones, and restriction badges. Constrains `zone` options to the selected SKU's supported zones when loaded. Manual free-text entry always remains available. Fresh confirmed restrictions **warn** without blocking. Always displays *"Live offerings · session-only · does not guarantee deployment capacity."* |
| **E — Security & Privacy** | Fail closed until `workspaceId` is authorized (`connection_scope` + `connection_root`). Strict `location` validation (`^[a-z0-9]{2,40}$`) and optional UUID `subscriptionId` validation to prevent batch/shell metacharacter injection. Bounded stdout (`4 MiB`), SKU cap (`1,000`), byte-buffer wiping, zero raw `stderr`, zero emails/tokens/unmasked account IDs. Session-only in-memory cache in Extension host (never persisted to disk, wiped on workspace close/account disconnect, excluded from AI context; only the explicitly selected `size` string enters `resource.settings`). |

## 2. Canonical Protocol v1 Contract (Additive)

**Request:** `listAzureVmSizes`
```json
{
  "workspaceId": "<opaque-workspace-id>",
  "location": "uksouth",
  "subscriptionId": "<optional-uuid>"
}
```

**Response:**
```json
{
  "status": "ok",
  "location": "uksouth",
  "refreshedAt": "2026-12-06T23:10:00Z",
  "skus": [
    {
      "name": "Standard_D2s_v5",
      "family": "standardDSv5Family",
      "tier": "Standard",
      "vCpus": 2,
      "memoryGb": 8,
      "zones": ["1", "2", "3"],
      "restricted": false,
      "restrictedZones": [],
      "restrictionReason": null
    }
  ],
  "truncated": false
}
```

`status` is one of: `"ok" | "cliMissing" | "notSignedIn" | "noAccess" | "timedOut" | "failed"`.

## 3. Non-Goals (Deferred to Later Slices)
- AWS / Google Cloud live offerings (independently gated).
- Disk SKUs, VM images, quota checks, brownfield inventory, and remote-state operations.
- Encrypted offline disk cache (session-only in-memory cache only in V1).
