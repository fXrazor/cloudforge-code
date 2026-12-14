# Which infrastructure will CloudForge change?

Deployment scope audit · 14 December 2026 · Windows source and local plan probes

**Decision. Keep deployment to one reviewed root at a time.** Resolve the actual cloud destinations and state location before adding orchestration. A successful sign-in proves access to an account. It does not establish which provider configuration a resource uses. The present review can miss an account override, and two different selections can share state.

## What an operator can rely on today

| Question | Observed behavior | Operational consequence |
| --- | --- | --- |
| Can I open several architectures? | Yes. Deployment uses a selected writable architecture. One running deployment per window service. | A second window has a separate service. Avoid concurrent work on a shared state. There is no shared queue. |
| Can one root reference two subscriptions or clouds? | The editor supports provider aliases. The runner requests up to three cloud families. Terraform resolves actual provider bindings. | Do not treat the list in confirmation as proof of the destinations. Defer managed multi-target applies until verified. |
| Does switching subscription or browsing regions retarget existing resources? | Region discovery follows the project's default link. Existing HCL, provider mappings and variable values remain significant. | Check the resource and module bindings. A region in the picker does not establish availability for another alias, service, SKU or zone. |
| Does choosing Production give me separate state? | The toolbar label is component state. The service reads the engine workspace separately. Changing a variable file leaves that workspace unchanged. | A new input file on the same state can propose replacement or deletion of existing infrastructure. Separate independent deployments physically. |
| Can I use a remote backend or a linked read-only checkout? | Stage 15 refuses declared non-local backends, cloud blocks and linked read-only roots. | Keep the existing authorised pipeline for these roots. Never strip the backend, copy production state or disable locks to make a run work. |
| Can Deployment Center run a whole project? | Its visible progress, history and plan review operate over single runs. The app-wide Stage 13 coordinator and batch calls are still design and fixtures. | No durable cross-window approval, dependency scheduling or automatic recovery today. |

**For existing work** identify the root, actual workspace, effective local state path, source revision and exact input file. Inspect every provider and module mapping. If an identity, state owner or input winner is uncertain, stop before a managed plan. Keep editing and local validation available. Never clear a missing alias warning by adding a second source for that account variable.

## Where the review diverges from execution

Paths below are relative to the indicated checkout at the revisions in the evidence section.

1. **Selection.** Desktop [VisualTopbar](../../extensions/cloudforge/studio/src/VisualTopbar.tsx) lines 47 and 69 hold the environment label. [App](../../extensions/cloudforge/studio/src/App.tsx) carries a selected variable file into deploy and destroy. [Extension host](../../extensions/cloudforge/src/extension.ts) lines 3931, 3998 and 4029 show that the standalone plan and Deployment Center replan paths can omit that selection. Present the exact file on every path and require a new review when it changes.
2. **Input review.** In `extension.ts` lines 3694–3745 the host blocks missing or conflicting inputs before it asks for linked providers. It does pass the input review revision to prepare. Backend `service/src/inputs.rs` lines 143–170, 356–526 address workspace, defaults, protected values and files. The later deployment check can accept a missing name from the process environment. The earlier review has no linked alias contribution. These two decisions must use one service result.
3. **Discovery.** [Cloud Accounts model](../../extensions/cloudforge/src/sidePanel/model.ts) lines 630–709 and `extension.ts` line 2129 use graph type prefixes and linked defaults. Disabled links, failure to list links, or insufficient graph information can produce an empty list. [Native confirmation](../../src/vs/code/electron-main/cloudForgeServiceChannel.ts) around line 2499 describes an empty list as local providers only. Distinguish proven local, verified cloud, and unverified. Inspect data reads, module mappings and state-only operations as well as canvas resources.
4. **Credentials.** Backend `service/src/main.rs` lines 2972–3054 takes provider families. `service/src/credentials.rs` lines 6163–6232 checks the default and every linked alias for each family. An unused expired alias can block a plan. `service/src/cloud_connections.rs` lines 641–690 derives alias environment variables. `service/src/credentials/live_regions.rs` uses a default connection. Project secrets and workspace-scoped inputs have different scopes. A signed-in CLI, SDK discovery result and the engine's provider credential chain can differ.
5. **State and approval.** Backend `service/src/deploy.rs` lines 156–211, 355–432 and 525–694 checks declared backends, takes normal engine locks, refreshes, and verifies a one-use token, working directory, 15-minute expiry, revisions, projected cloud targets and saved plan hash. Preserve these checks. A masked display record cannot establish an immutable account or role. A local backend can specify a custom path. The initialized backend, current workspace, effective file and state version need independent proof. Stage 15 has no cancel operation or durable recovery. An interrupted apply may have changed infrastructure.

## Reproduction and verification

Desktop `c417c3d269352c3c83b58517c0ed5c86aecf46b3` and backend `a13cf00d3a51dc2226600401a03eadcd9d1dfb1e` on `codex/build-20261213`. The local debug service used for probes reported build stamp `7ddaee2b4deaeb7056c0d081da8afc3b6b02999c` from the preceding source session. These are characterization results, not a fresh release build. No apply, destroy, cloud sign-in, user credentials or live resource changes.

| Probe | Observed on disposable roots |
| --- | --- |
| Generate `aliasProviderBlock('azure','west')`, bind a resource to `azurerm.west`, set synthetic default and west links and call `studioInput` inventory | `west_subscription_id` missing. With a different value in selected `west.tfvars`, no missing name or conflict. |
| Separate engine-only root with one variable and outputs for its value and `terraform.workspace` | Both Terraform 1.15.8 and OpenTofu 1.13.9 chose the environment value alone, then `terraform.tfvars` over it, then the explicitly selected file over both. All six plans stayed in workspace `default`. This demonstrates precedence, without executing an Azure provider. |
| Call `planCloudProviders` directly | Three linked defaults and matching types yielded Azure, AWS and Google. An alias-only Azure link, or a graph containing only the type `module`, yielded no families. This tests the helper in isolation. |
| Generate aliases `dr-east` and `dr_east` | Both produced `dr_east_subscription_id` and `dr_east_tenant_id`. Reject collisions before starting a process. |
| Prepare built-in `terraform_data` through the service on both engines | Default local, initialized local with `path = "alternate.tfstate"`, and named workspace `qa` all reached ready. Inventory reported `qa` correctly. Editing `terraform.tfvars` after review returned `STALE_SOURCE` in all six cases. No writes by apply were tested. |
| Declare an S3 backend and prepare on both engines | Both returned `INVALID_STATE`. No remote initialization. |
| Existing test suites | 36 passed across `cloudAccounts.test.ts`, `deployment.test.ts`, `deploymentCenter.test.ts` and Studio `outputs.test.ts`. Backend protocol fixture checker passed. Passing fixtures do not establish coordinator runtime support. |

Local reproduction from the desktop worktree with the original debug binary, Node 24.22.1 and both engines on PATH. Scripts and sanitized logs are local audit evidence outside version control. They use temporary directories. For a rebuilt service use its own handshake stamp.

```powershell
$evidence = 'C:/Users/dalep/.codex/cloudforge-source-20261214/deployment-audit'
$service = 'C:/Users/dalep/.codex/worktrees/inputs-d3f9/CloudForge-Backend/service/target/debug/cloudforge-service.exe'
$stamp = '7ddaee2b4deaeb7056c0d081da8afc3b6b02999c'
python "$evidence/verify.py" $service $stamp
python "$evidence/state.py" $service $stamp
```

No real identity exchange, role assumption, cross-tenant permissions, concurrent apply, restart recovery, installed desktop or remote-state behavior was proven. Require controlled integration evidence before promoting any of those claims.

## How to divide a real deployment

A project groups related work within a trust boundary. An architecture is an independently reviewed root with a single state for each deployment instance. A provider configuration identifies how a resource is reached. An environment is a named selection of roots, inputs and bindings with verified state separation. An Azure directory tenant identifies an identity boundary. A customer tenant is an application or commercial isolation decision. They need not coincide. Use separate grants, credential scopes and state access for customers requiring isolation. A project label alone does not enforce that separation.

| Situation | Recommended shape | What must be visible before approval |
| --- | --- | --- |
| Hub and spoke in two subscriptions, same operator and lifecycle | One root can use two explicit AzureRM configurations. Pass the correct configuration into each module. Split roots if ownership, deletion rights or release cadence diverge. | Tenant and subscription for both bindings, principal, locations and operations under each. One approval covers the entire plan. |
| Same sign-in invited into different Entra directories | Prefer separate roots and state per administrative boundary. Require each tenant's authenticated context. | Show the directory with the subscription. Reauthenticate only the affected binding. Never silently substitute the active directory. |
| Dev, test and production from the same design | Reuse a versioned module or design. Give each deployment its own independently verified state, inputs and authority. | Environment, real engine workspace and state identity together. Promotion does not copy secrets, approval or state. |
| Active and standby regions | Use one root when both must change together. Use separate regional roots for independent failover and recovery. | All resolved locations, global resources and service-specific exceptions. Region discovery is scoped to the actual target. |
| Azure network, AWS service and Google analytics | Separate roots by default. One multi-provider plan is acceptable only if one operator controls all changes with the same lifecycle. | Provider configuration, scope and failures per destination. One Terraform apply provides no cross-cloud rollback guarantee. |
| Multiple paying customers | Reuse code with isolated project access, bindings and state where customers require separation. If infrastructure is shared, explicitly name that shared scope. | Customer or shared ownership and who may approve. Do not infer isolation from an Azure subscription count. |

### Provider-specific evidence

- **Azure.** Verify cloud environment, directory, subscription and principal for AzureRM or AzAPI. Directory-only operations need their actual directory scope. Check location on each resource, including global services. A user's existing sign-in can be a source of credentials. SDK discovery alone does not configure the provider process. [Microsoft authentication guidance](https://learn.microsoft.com/en-us/azure/developer/terraform/authenticate/authenticate-to-azure) and [multitenant resource organization](https://learn.microsoft.com/en-us/azure/architecture/guide/multitenant/approaches/resource-organization).
- **AWS.** Resolve the final account, partition and role after any role assumption. A profile name is only a selector. Check region overrides against the installed provider version and resource type. Prefer temporary credentials. [AWS security guidance](https://docs.aws.amazon.com/prescriptive-guidance/latest/terraform-aws-provider-best-practices/security.html) and [regional overrides](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/guides/enhanced-region-support).
- **Google Cloud.** Identify the effective principal including impersonation, target project or higher scope and the resource's region, zone or global scope. Application Default Credentials can differ from the interactive CLI account. [Google authentication](https://docs.cloud.google.com/docs/terraform/authentication) and [root module practices](https://docs.cloud.google.com/docs/terraform/best-practices/root-modules).
- **Terraform.** Follow the provider source and static module mappings. Child aliases need explicit configuration, and alias-only roots can leave an implied empty default. Respect [provider configuration](https://developer.hashicorp.com/terraform/language/block/provider), [module inheritance](https://developer.hashicorp.com/terraform/language/modules/develop/providers) and [input precedence](https://developer.hashicorp.com/terraform/language/values/variables). If a module, expression, plugin version or external credential chain makes a target unknowable, explain the blocker before a managed operation.

### Example in Deployment Center after orchestration is available

A production release for one customer spans two Azure subscriptions, two regions and two other clouds. Every row below represents an independent root and distinct state.

| Architecture | Destination | Waits for | Initial status |
| --- | --- | --- | --- |
| Hub | Directory A · Network subscription · UK South | None | Ready for plan |
| Primary | Directory A · Workloads subscription · UK South | Hub | Waiting for Hub |
| Standby | Directory A · Workloads subscription · West Europe | Hub | Waiting for Hub |
| Events | AWS · production role · eu-west-1 | Primary | Waiting for Primary |
| Reporting | Google Cloud · analytics project · europe-west2 | Events | Waiting for Events |

1. Select the release and inspect a compact dependency list in Deployment Center. Show the root, action, environment, state label, workspace, bindings and variable sources. Expand a row for resource counts and issues. Link back to the exact provider, file or Cloud Accounts entry. Keep the canvas free of a second deployment dashboard.
2. Reject cycles, duplicate state ownership and ambiguous bindings before scheduling. Plan Hub, review the saved plan and approve Hub only. Record success before resolving downstream inputs. Share named, minimal outputs through an authorized interface. [Reading remote state can grant access to the entire snapshot](https://developer.hashicorp.com/terraform/language/state/remote-state-data).
3. Primary and Standby can plan independently after Hub succeeds, subject to the concurrency bound. Review each plan separately. If Primary fails, block Events and Reporting. Preserve Standby's outcome and reconcile partial changes before a fresh plan. A mandatory failover policy would add an explicit Standby prerequisite.
4. Destroy is a separately reviewed operation with dependency order reversed. Guard retained consumers and shared foundations. Never infer permission to destroy everything from the original deployment approval.

### Three checks that must stay separate

| Check | Identity and behavior |
| --- | --- |
| Same state? | Compare the actual storage object across roots, windows, users' labels and engine selections. For local state resolve initialized backend, workspace and effective path including custom paths and filesystem aliases. Serialize competing access. Retain backend locks and reject uncertain ownership. |
| Same approval? | Bind the actual principal and destination per provider configuration, resource scopes, root, action, source and modules, provider lock and runtime, ordered input sources, versioned secret references, state identity and revision, and exact saved plan. Recheck before apply. A changed target on unchanged state needs explicit reconciliation. |
| Same request? | In the future coordinator, retrying the same request key and content recovers its record. Reusing a key with changed content fails. A new key cannot bypass the state guard. |

[CLI workspaces](https://developer.hashicorp.com/terraform/cli/workspaces) do not provide separate access controls. Check [local backend paths](https://developer.hashicorp.com/terraform/language/backend/local) and [engine locking](https://developer.hashicorp.com/terraform/language/state/locking). Protect [saved plans](https://developer.hashicorp.com/terraform/cli/commands/plan) as sensitive files. Keep raw plans, state, full account identifiers and secret material out of public projections and logs.

## Brainboard comparison and handoff reconciliation

Brainboard documents [state per architecture](https://docs.brainboard.co/data/data-structure/cloud-architecture), [custom provider configurations](https://docs.brainboard.co/data/cloud-providers/customize-provider-configuration), and [design synchronization that preserves environment-specific values](https://docs.brainboard.co/data/data-structure/cloud-architecture/synced-architectures). Its [CI/CD designer](https://docs.brainboard.co/automation/ci-cd-designer) separates workflow stages and approvals. Adopt those distinctions in the existing Studio and Deployment Center. These references do not establish Brainboard's locking, identity verification or retry semantics.

Backend `docs/superpowers/specs/2026-12-01-app-scoped-run-orchestration-design.md` and `tasks/plan.md` describe the approved coordinator. Only the Stage 13 protocol and fixtures were locked. In `docs/protocol/cloudforge-service-v1.md` Stage 13 describes intended operations including up to 32 children and 64 dependency edges. Stage 15 describes the current per-window path. No runtime registration for `registerDeploymentScope`, `startDeploymentBatch` or `approveDeploymentPlan` was found in the paired sources.

**Contract review needed before implementation.** Stage 13 sorts selected filenames for its target tuple. That loses execution order when assignments overlap. Keep effective order in the approval identity and use a separate physical state guard. Stage 15 describes the default local path, yet custom local paths pass the gate. Its prepare table also omits reviewed input fields used by the desktop. Reconcile these details in the canonical backend protocol and fixtures before claiming interoperability. Keep the existing coordinator design and avoid a second scheduler. See the [approved capability order](../../spec/capability-map.md#deployment-targets-and-state-safety).
