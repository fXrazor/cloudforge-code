# Workbench Click-Through Setup Guide

## Prerequisites

### 1. Code OSS Desktop
- **Requirement:** Code OSS (Visual Studio Code) installed
- **Ports:** Unique debug ports required for extension host
- **Profile:** Isolated throwaway profile

### 2. Rust Backend Service
- **Location:** `Z:\CloudForge-Backend`
- **Build:** Follow `HANDOFF.md` instructions
- **Service:** CloudForge Rust service for graph/validation
- **Ports:** As specified in backend handoff documentation

### 3. Extension Host
- **Launch:** `code --profile github --disable-gpu`
- **Extension:** CloudForge extension (vsix or development mode)
- **Environment:** Isolated profile (`--profile github`)

### 4. Backend Service Startup
From `Z:\CloudForge-Backend`:
```powershell
# Follow HANDOFF.md for specific instructions
# Typically:
cargo build --release
# Or: cargo run (depends on setup)
```

### 5. Launch Sequence
1. **Start Rust backend** (from `Z:\CloudForge-Backend`)
2. **Launch Code OSS** with isolated profile:
   ```powershell
   code --profile github --disable-gpu
   ```
3. **Wait for extension to load** (may take 10-30 seconds)
4. **Verify CloudForge panel** appears in sidebar
5. **Test click-through:**
   - Open architecture canvas
   - Select a resource
   - Click "Open Terraform source" 
   - Verify forms render correctly

### 5. Verification Steps
| Check | Expected | Method |
|-------|----------|--------|
| Extension loads | No errors in console | Browser/terminal output |
| Resources render | Forms appear for all 66 resources | Select resource → open forms |
| Metadata fields visible | `helpUrl`, `tutorialUrl`, `riskGuidance` visible | Resource attribute inspector |
| Reference chains work | Dependency links visible | Open resource with dependencies |
| `architectureDiagnostics` works | No "complete nested schema unavailable" errors | Run diagnostics on resources |

### 6. Known Issues & Workarounds
| Issue | Workaround |
|-------|------------|
| Extension hot-reload required | Restart Code OSS profile |
| First-load latency | 10-30 seconds (normal) |
| Missing resource forms | Verify `hasSource: false` resources | 
| Diagnostics stale | Refresh catalog (`Ctrl+Shift+P` → `CloudForge: Reload Catalog`) |

### 7. Troubleshooting
| Symptom | Cause | Fix |
|-------|----------|-----|
| Extension fails to load | Rust backend not running | Start backend service |
| Forms show empty | `hasSource: true` without live schema | Ensure live schema loaded |
| Diagnostics error | Missing catalog data | Run `CloudForge: Reload Catalog` |
| Port conflicts | Port already in use | Use different debug profile |

### 8. Quick Start Checklist
- [ ] Rust backend running (`Z:\CloudForge-Backend`)
- [ ] Code OSS launched with `--profile github`
- [ ] CloudForge extension loaded (no red errors)
- [ ] Can select a resource and see forms
- [ ] Metadata fields visible (`helpUrl`, etc.)
- [ ] Reference chains work (dependency links)
- [ ] Diagnostics pass without "complete nested schema unavailable"

---
## 9. Code Changes Status

**All A1-A4 changes merged to `main`:**
- ✅ Azure: 29 resources (target: 21)
- ✅ AWS: 20 resources (target: 20)
- ✅ GCP: 17 resources (target: 17)
- ✅ 9 A1 metadata fields on all attributes
- ✅ Reference chains verified (Azure VM→managed_disk→snapshot/image/encryption_set; AWS instance→ebs_volume→snapshot; GCP instance→compute_disk→snapshot)
- ✅ TypeScript: `tsc --noEmit` clean
- ✅ Tests: 452/453 pass (1 pre-existing failure)

**No additional code changes needed** for Workbench click-through.
The code is ready — only the runtime setup is required.

---
## 10. Agent Skills Implementation (Optional)

If implementing agent skills for Terraform resource discovery:

```typescript
// Example skill: terraform-resource-auditor
// Reference: extensions/cloudforge-studio/src/cloudlab-core/catalog/index.ts

async function auditProviderResources(provider: ProviderId): Promise<CoverageReport> {
  const registryModules = await fetchRegistryModules(provider);
  const projectResources = loadProjectResources(provider);
  const coverage = analyzeCoverage(registryModules, projectResources);
  return coverage;
}

// Integration points:
// - Use getDef() from './cloudlab-core/catalog/index.ts'
// - Preserve 9 A1 metadata fields on all attributes
// - Maintain refTypes chains for dependency visualization
// - Integrate with editableFields() from './formDefinition.ts'
```

---
**Report generated:** December 8, 2026  
**Status:** Code changes complete, runtime setup required  
**Next:** Run Code OSS + Rust backend for Workbench click-through