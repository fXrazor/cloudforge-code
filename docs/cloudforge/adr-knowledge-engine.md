# ADR: cloud documentation from the providers' MCP servers, with a small file cache

Accepted by Dale, 23 December 2026 ("assess the overengineering of this ... or just use the MCP for the cloud providers").

## Context

The AI should answer from current official documentation, quickly, with few tokens, on small models too. An outside proposal suggested a SQLite file for each cloud with full-text and vector search, a graph database, 512 MB to 8 GB of memory and downloaded documentation.

## Decision

- Ask the providers' own servers: Microsoft Learn (Azure, Entra, Microsoft 365, PowerShell), AWS Knowledge and Google Developer Knowledge. Terraform types are read from the provider's repository at the locked version. All three search without a key.
- Route with fixed rules. Clean the query before it is sent.
- Keep answers as JSON files with address, date and hash, 20 MB by default.
- Keep relationships in memory, built from the built-in templates. No graph database.
- For a pasted exam question the desktop fetches the pages before the model starts.

## Why not a database

Twenty self-written exam questions (10 Microsoft, 7 AWS, 3 Google) against the live servers. "Answer found" means the deciding term is in the pages' titles or text:

| Token limit | Average used | Answer found | New question | Same question again |
| --- | --- | --- | --- | --- |
| 1000 | 901 | 19 of 20 | 0.1 to 1.5 s, half under 1 s | up to 3.2 ms |
| 600 | 522 | 15 of 20 | 0.3 to 2.1 s | up to 2.1 ms |

A model needs seconds to answer, so a faster index would not be felt. A SQLite FTS5 version with study packs was started and removed for that reason: it adds a native dependency, a schema to migrate and stale copies.

## Look again when

- People use offline mode for study and miss pages: add study packs.
- The cache grows past a few hundred answers: the first offline search reads them all (512 ms for 500) and an index starts to pay off.

## Consequences

A new question needs the internet. The servers can change or limit requests: tool names are read from each server, a failing source is left alone for a minute, and older copies are used and marked.

## Update, 28 December 2026: the library is searched by meaning, still without a database

This decision is about official documentation and still holds. For the template library Dale asked about a vector database. A trial showed that the word search found 8 of 25 requests in everyday words. A small model in the engine finds most of them, and about 400 texts need no database. Decision 60 in `agent-and-quiz-studio.md` has the reasons.
