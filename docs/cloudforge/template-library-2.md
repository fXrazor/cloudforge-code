# Template Library 2.0, cloud knowledge and learning AI

> 24 December 2026, Dale: the library is for **quick starts and work**. Facts come from the providers' own pages, not from memory. There is no built-in question bank. The next two sections say what that changed; the rest is the state of 23 December.

## A deployment guide with every template

`src/templates/templateGuide.ts` writes the guide from the template's own `learning` notes and parameters: what you need first, values to fill in, deploy, finish and check, safety, cost, removal, what each part does, official pages.

- In the library it is the tab "Deployment guide".
- After "Create architecture" or "Add to architecture" the same text becomes a runbook in the project documents, `docs/runbooks/Deploy <name>.md`, with steps to tick off and links to the resources. A page with that title that is already there is never changed.
- It says which values were filled in, never the values. Secrets are named with where to set them.
- To add to it, write `afterDeploy`, `prerequisites` and `permissions` in the template's `learning.json`. Do not write a second guide elsewhere.

The 40 study labs (category `fundamentals`) have their own shelf at the end. Quick starts (Basic), workloads and platforms come first.

## Explained in plain words

Next to the guide is the tab "Explained simply": what each block is, why it is there and whether you need it, without cloud knowledge. The same text becomes a page in the project. How it works and how to add to it: `extensions/cloudforge/src/learning/plainWords/README.md`. A template adds its story in `learning.plain`.

## Checked against the official pages

All 48 templates that are not labs were compared with these on 24 December 2026. Look here again before changing a version or a size.

| Changed | To | Official page |
| --- | --- | --- |
| RDS and three-tier PostgreSQL | 18 | https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-versions.html |
| Cloud SQL | POSTGRES_18 | https://docs.cloud.google.com/sql/docs/postgres/db-versions |
| Azure PostgreSQL compute | `GP_Standard_D2ds_v5` | https://learn.microsoft.com/en-us/azure/postgresql/compute-storage/concepts-compute |
| Load balancer TLS policy | `ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09` | https://docs.aws.amazon.com/elasticloadbalancing/latest/application/describe-ssl-policies.html |
| Lambda runtime | python3.14 | https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html |
| Azure WAF rule set | `Microsoft_DefaultRuleSet` 2.2 | https://learn.microsoft.com/en-us/azure/web-application-firewall/ruleset-support-policy |
| Azure NAT gateway | StandardV2 | https://learn.microsoft.com/en-us/azure/nat-gateway/nat-overview |
| Test VM size, also in Studio's quick-start values | `Standard_B2s_v2`; new subscriptions cannot create `Standard_B2s` | https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/lifecycle/retirements-and-capacity-restrictions |
| Defender for DNS plan | Removed | https://learn.microsoft.com/en-us/azure/defender-for-cloud/defender-for-dns-introduction |
| Ingress controller of the Kubernetes web app | Asked for, no nginx default; ingress-nginx has ended | https://kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/ |
| Container Apps | Pulls images with a managed identity | https://learn.microsoft.com/en-us/azure/container-apps/managed-identity-image-pull |
| ECS Fargate | A running service behind a load balancer, with rollback | https://docs.aws.amazon.com/AmazonECS/latest/developerguide/deployment-circuit-breaker.html |

New templates and what they follow:

| Template | Official page |
| --- | --- |
| Terraform state for Azure, AWS and Google Cloud | https://developer.hashicorp.com/terraform/language/backend and https://docs.cloud.google.com/docs/terraform/resource-management/store-state |
| Azure Functions, Flex Consumption | https://learn.microsoft.com/en-us/azure/azure-functions/functions-create-first-function-terraform |
| Azure VM backup | https://learn.microsoft.com/en-us/azure/backup/backup-azure-vms-enhanced-policy |
| Azure site-to-site VPN | https://learn.microsoft.com/en-us/azure/vpn-gateway/tutorial-site-to-site-portal |
| Private EC2 through Systems Manager | https://docs.aws.amazon.com/systems-manager/latest/userguide/setup-create-vpc.html |
| Deploy role for GitHub Actions | https://docs.github.com/actions/deployment/security-hardening-your-deployments/configuring-openid-connect-in-amazon-web-services |

CloudForge's Deploy works with local state only, so the state templates are for architectures that a pipeline or a terminal deploys. Their guides say so.

23 December 2026, branch `claude/project-thread-7u02f9` in cloudforge-code, cloudforge-backend and cloudforge-agent. Nothing here has been run in the installed Windows app yet. Decision record: [adr-knowledge-engine.md](adr-knowledge-engine.md). Checks for the AI itself: [ai-evaluation.md](ai-evaluation.md).

## Gap analysis

| Capability | Was | Gap | Done | Where | Priority |
| --- | --- | --- | --- | --- | --- |
| Container inheritance | Defective | About 1,060 Azure types sat in a resource group without taking its name; optional arguments were dropped when the full form loaded; a container could overwrite a value from the files | One resolver for all providers: hand-written rules, then the provider schema. A value from the files wins; a clash is an issue with a fix | `studio/src/containerRules.ts`, `resourceHierarchy.ts` | 1 |
| Existing templates | Partial | 23 of 40 had layout faults; Google templates refused provider 6 to 8; Pub/Sub dead letters lacked a role | Repaired; engine version stated | `service/templates/builtin` | 1 |
| Small templates | Missing | Few one-concept templates | 40 labs | `service/templates/labs` | 1 |
| Teaching content | Missing | README only | `learning` in each manifest: scenario, objectives, exercises, quiz, notes for each resource, permissions, dated estimates, links | `service/src/templates/learning.rs` | 1 |
| Library | Functioning | Checked every card's fit when opened; stopped at 200 templates | Fit checked for cards on screen; paging; Learn tab, exam and readiness filters | `resources/templates/library.js`, `src/templates` | 2 |
| Project context for the AI | Functioning | The chat did not know which block was selected | Sent with the message | `cloudforge-context`, `src/aiStudio` | 2 |
| AI Studio | Defective | A save wiped the chat; a crash lost it; provider errors were swallowed | Chats survive saves, crashes and model changes; errors shown with retry | `src/aiStudio/aiStudio.ts`, `modelBridge.ts` | 1 |
| Official documentation | Missing | The agent answered from memory | Provider MCP servers, a local copy, offline mode, settings | `service/src/knowledge` | 2 |
| Learning mode | Partial | A Teach agent without labs or hint rules | Hints first, labs, quizzes, pasted exam questions | `cloudforge-plugin`, `examQuestion.ts`, `quizFlow.ts` | 2 |
| Proposals and approvals | Functioning | None | Unchanged: the AI only proposes | | |

## How it fits together

```
Studio canvas ── selected block ─┐
Template Library ── lab, quiz ───┤
                                 v
AI Studio (src/aiStudio) ── engine (cloudforge-agent) ── context graph of the open architecture
      │                                │
      │ searchKnowledge                │ MCP: cloudforge_search_docs, cloudforge_service_graph,
      v                                v      templates, proposals
cloudforge-service: knowledge/ route -> cache -> client ── Microsoft Learn, AWS, Google (MCP)
                               graph <- built-in templates      Terraform provider pages (GitHub)
```

- **Order of dependencies:** backend first, then agent, then desktop. An older service answers `searchKnowledge` with "method not found" and the chat goes on without pages. An older engine has no `cloudforge_quiz`; quizzes from labs and exams still work.
- **One source for teaching:** README, canvas notes, library filters and quizzes all come from the manifest's `learning` object.

## Settings

`cloudforge.docs.lookup` (online, offline, off), `cloudforge.docs.cacheMegabytes` (20) and `cloudforge.docs.tokens` (1000). They reach the MCP server as `CLOUDFORGE_DOCS_MODE`, `CLOUDFORGE_DOCS_CACHE_MB` and `CLOUDFORGE_DOCS_TOKENS`, and the service with each `searchKnowledge` call.

## Compatibility

- Template ids are unchanged. `learning` is optional, so packages without it still load.
- No project file changes. Quiz results and open labs are kept in the window's own storage.
- The first upgrade needs nothing from the person. Deleting `<service data>/knowledge` only means pages are fetched again.

## Acceptance and how it is checked

| Claim | Check |
| --- | --- |
| Containers give the right references for every provider | `studio/src/containerRules.test.ts`, `containerFollow.test.ts` |
| All 88 templates are valid and fit the canvas | Rust `templates::` tests; `studio/scripts/template-layout.ts` |
| Documentation goes to the right source, private words stay here, a failing source is left alone | Rust `knowledge::` tests |
| Chats survive saves, crashes and model changes; exam questions get pages and next steps | `test/aiStudioSession.test.ts` with a stand-in engine |
| Deployment guides | `test/templateGuide.test.ts` |
| Quizzes | `test/quiz.test.ts`, `test/questionWriter.test.ts`, `test/studyFlow.test.ts`, `cloudforge-context/test` |
| Speed | Rust `template_timings` and `knowledge_timings` (ignored tests), `scripts/template-timings.ts` |

## Open

- Pasted Terraform without a layout can put a resource that fits several networks, such as a peering, in the wrong one.
- `azure-edge-perimeter` and `azure-secure-spoke` are folders without a registration in `service/templates/builtin`; left as they were.
- The AI sees one architecture at a time, as last saved.
- A documentation request that has started cannot be cancelled; it ends after 12 seconds.
