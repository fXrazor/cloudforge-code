# Spec: Hybrid Search & Typo-Tolerant Retrieval (`hybrid-search`) — V1

## Objective

Upgrade CloudForge's in-process Rust retrieval layer (`cloudforge-service`) so quick, misspelled, shorthand-heavy, or multi-sentence prompts resolve accurately on Turn 1 without adding an external vector database daemon.

Today, CloudForge already ships a local quantized `all-MiniLM-L6-v2` neural model (`service/meaning/src/model.bin`, 22.4 MB, 384-dim, AVX2) with pre-computed vectors for 4,800+ provider types (`directions.bin`, 1.87 MB) and ~390 template blocks (`library.bin`, 153 KB). Four concrete gaps still confuse agents:
1. **No typo tolerance:** Misspelled words (`eresouce`, `perring`, `stroage`, `machien`, `smae`) shatter WordPiece subwords and miss exact keyword lookups.
2. **Fragmented shorthand dictionaries:** `catalogue` expands 8 shorthands, `recall` 25, and `project_index` 13 groups — missing common acronyms (`ni`/`nic`, `nsg`, `kv`, `acr`, `appgw`, `waf`, `pip`, `udr`, `peering`, `pe`, `sg`, `alb`, `nlb`, `tgw`, `nat`, `disk`).
3. **50-word query cutoff & unindexed surfaces:** `cloudforge-meaning` truncates at 64 tokens, dropping details in long prompts/scenarios; reviewed modules (`modules.json.gz`) and CloudForge capabilities are not vector-indexed.
4. **No ambiguity signal:** Close top matches across distinct services/architectures are returned flat without signaling ambiguity to the agent.

**Users:** Any person prompting Workbench Chat, CloudForge Agents, or Learning Studio Scenario Builder — especially fast, informal, or typo-prone phrasing.

## Tech Stack

- **Language & Runtime:** Rust (Edition 2024) inside `E:\CloudForge-Backend\service` (`cloudforge-service` + workspace crate `cloudforge-meaning`).
- **Existing dependencies reused (zero new external services):** `cloudforge-meaning` (quantized `all-MiniLM-L6-v2`, 384-dim), `serde`, `serde_json`, `sha2`, `flate2`.
- **Optional pure-Rust helper (only if needed; trivial to implement in ~60 LOC without a crate):** Damerau-Levenshtein edit distance (1–2 edits) + ASCII character trigram index in a small `service/src/knowledge/normalize.rs` module (preferred: zero new crates).

## Commands

Run from `E:\CloudForge-Backend\service` (or isolated worktree under `E:\CFStage`):

```powershell
# Format check
rustfmt --edition 2024 --check src\knowledge\normalize.rs src\knowledge\recall.rs src\knowledge\catalogue\mod.rs src\project_index\search.rs meaning\src\lib.rs

# Targeted search & meaning tests
cargo test --lib -j 2 knowledge:: -- --test-threads=1
cargo test --lib -j 2 project_index:: -- --test-threads=1
cargo test -p cloudforge-meaning

# Rebuild bundled vectors after templates, modules, or provider schemas change
cargo test --lib -j 2 knowledge::recall::tests::write_the_vectors -- --ignored --nocapture
cargo test --lib -j 2 knowledge::catalogue::tests::write_the_directions -- --ignored --nocapture
cargo test --lib -j 2 knowledge::catalogue::modules::tests::write_module_vectors -- --ignored --nocapture
```

## Project Structure

```text
service/meaning/src/
  lib.rs                           → Add multi-chunk sliding-window embedding (`direction_long`: pools up to 4 overlapping 64-token windows, L2-normalized) alongside `direction`

service/src/knowledge/
  normalize.rs                     → NEW: Single source of truth for cloud shorthand expansion (60+ Azure/AWS/GCP/K8s/Entra terms), vocabulary-backed Damerau-Levenshtein typo correction (edit distance <= 2 for len >= 5, <= 1 for len 4), and Reciprocal Rank Fusion (RRF) + ambiguity scoring
  recall.rs                        → Use `normalize.rs` + `direction_long` + RRF across templates, saved architectures, and blocks; expose `ambiguous` / `alternatives` hint when top-2 distinct intents are within margin
  catalogue/mod.rs                 → Use `normalize.rs` + `direction_long` + trigram/fuzzy fallback over 4,800+ provider types; expose `ambiguous` candidates
  catalogue/modules.rs             → Add pre-embedded vector support (`module_vectors.bin`, rebuilt via test/script) + RRF search over reviewed modules (auto-scaling when Codex PR #87 adds 136+ modules)
  meaning/mod.rs                   → Keep `library.bin` + add `capabilities.bin` (or include capability cards in `library.bin`) so CloudForge's own tools/features are semantically searchable

service/src/project_index/
  search.rs                        → Use shared `normalize.rs` shorthands + bounded fuzzy match against indexed workspace terms (keeping `project_index` fast and secret-free)

docs/cloudforge/
  extending-our-agents.md          → Document the single rebuild checklist when providers, templates, modules, or CloudForge capabilities change
```

## Code Style & Interface Contracts

```rust
/// Normalized query ready for both neural embedding and lexical/BM25 scoring.
pub struct NormalizedQuery {
    /// Original cleaned text with typos corrected and shorthands expanded for neural embedding.
    pub semantic_text: String,
    /// Exact + typo-corrected + expanded lexical tokens with per-token weights (1.0 exact, 0.75 fuzzy, 0.6 shorthand).
    pub terms: Vec<(String, f32)>,
    /// Corrections applied (e.g. `[("eresouce", "resource"), ("ni", "network interface")]`) for diagnostics/tests.
    pub corrections: Vec<(String, String)>,
}

/// Reciprocal Rank Fusion (k = 60) combining vector rank and lexical rank.
pub fn rrf_score(vector_rank: Option<usize>, lexical_rank: Option<usize>) -> f64 {
    const K: f64 = 60.0;
    vector_rank.map_or(0.0, |r| 1.0 / (K + (r + 1) as f64))
        + lexical_rank.map_or(0.0, |r| 1.0 / (K + (r + 1) as f64))
}

/// Signals when top hits represent genuinely distinct services/designs within a close score margin.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AmbiguityHint {
    pub ambiguous: bool,
    pub candidates: Vec<String>,
    pub reason: String,
}
```

Key rules:
- **Never correct valid identifiers or Terraform addresses** (skip typo correction on tokens matching `azurerm_*`, `aws_*`, `google_*`, `kubernetes_*`, `azuread_*`, or tokens already present in the known vocabulary or containing digits/slashes/CIDRs).
- **Single-pass bounded vocabulary lookup:** Build the known dictionary once via `OnceLock` from provider type words, plain-words dictionary, shorthand keys, and template titles (~3,500–5,000 unique words). Fuzzy lookup filters by length delta `<= 2` and shared first-or-trigram overlap before computing Damerau-Levenshtein, staying `< 0.5 ms` per query.
- **No silent secret leakage:** All query normalization runs strictly offline in Rust; no user text leaves the machine.

## Testing Strategy

- **Unit tests (`normalize::tests`):**
  - Typo suite covering real user typos (`"add a vm and ni in the sma eresouce group"`, `"vnet perring"`, `"stroage acount"`, `"firewal"`, `"machien"`, `"kuberenetes"`) proving exact intended expansions.
  - Preservation tests proving valid Terraform addresses (`azurerm_linux_virtual_machine`), CIDRs (`10.0.0.0/16`), VM SKUs (`Standard_D2s_v5`), and custom resource names (`az104vm4`) are **never** mangled.
- **Multi-chunk embedding tests (`cloudforge-meaning`):**
  - 180-word prompt whose key resource requirement sits in the final sentence still ranks the right resource/template in top 3 (whereas 64-token truncation previously missed it).
- **Retrieval regression suite (`recall::tests`, `catalogue::tests`, `project_index::tests`):**
  - Golden typo + shorthand + long-prompt benchmark table verifying Recall@3 >= 95% on curated everyday phrases across Azure, AWS, GCP, Kubernetes, and Entra ID.
  - Ambiguity test verifying `"add a database on azure"` returns `ambiguous: true` with distinct candidates (PostgreSQL / SQL / Cosmos), whereas `"add a linux vm with managed disk"` returns `ambiguous: false`.
  - Latency assertion: end-to-end `recall` + `catalogue` hybrid search stays `< 35 ms` in debug / `< 10 ms` in release.
- **Sync invariant test:** Like `the_library_comes_with_its_directions`, fail tests loudly if templates, provider types, or modules change without updating the bundled vector binaries.

## Boundaries

- **Always:**
  - Keep search 100% local, offline, and deterministic with zero external database processes.
  - Preserve existing MCP response fields (only add optional `ambiguous` / `alternatives` / `corrections` fields).
  - Run `rustfmt --edition 2024 --check` and full `knowledge::` + `project_index::` tests.
- **Ask first:**
  - Changing the embedding model (`all-MiniLM-L6-v2`) or increasing `model.bin` binary size significantly.
  - Adding any new Rust crate to `service/Cargo.toml`.
- **Never:**
  - Commit secrets or user project data into bundled `.bin` vector files.
  - Auto-rewrite user Terraform resource names or literal string values during query normalization.
  - Touch `modules.rs` / `modules.json.gz` in a way that conflicts with Codex PR #87 until PR #87 is merged or reconciled.

## Success Criteria

1. Typing `"add a vm and ni in the sma eresouce group"` resolves `azurerm_linux_virtual_machine` and `azurerm_network_interface` in top 3 results in `cloudforge_knowledge` / `recall`.
2. Typing `"vnet perring"`, `"kv"`, `"appgw"`, `"udr"`, `"acr"`, `"tgw"`, `"alb"`, `"sg"`, `"pe"` each return the exact matching provider resource(s) in top 3 without requiring full Terraform type names.
3. A 150-word scenario prompt whose target service appears in the last sentence retrieves that service in top 3 (no 50-word truncation blind spot).
4. Reviewed modules and CloudForge capability summaries are searchable semantically via `cloudforge_knowledge` and stay automatically verifiable via CI tests when updated.
5. All existing `knowledge::`, `project_index::`, and `mcp_server::` tests remain 100% green, with zero new external daemons.

## Out of Scope (Deferred)

- **V2:** Swapping `all-MiniLM-L6-v2` for a larger multilingual or code-specialized embedding model (e.g., BGE-small / Nomic Embed) — deferred unless Recall@3 benchmarks show MiniLM is the bottleneck after query normalization and multi-chunking.
- **V2:** Persisting per-project neural embeddings inside `<data>/index/` SQLite for 5,000+ file monorepos — deferred until real user workspaces exceed BM25 + fuzzy performance.

## Open Questions

None — ready for approval.
