# Governance: policy studio and workflow studio

Parked 31 December 2026. Dale stopped this work and asked for the discussion to be written down so another agent can pick it up later. No product code was written. The grill was not answered. This file is a record, not approval to build.

Do not implement this until Dale reopens it. Do not treat a recommendation in this file as a decision. Where this file says "confirmed", Dale said yes to that scope. Where it says "recommended" or "open", he did not answer.

A separate studio-form and secrets question started in the same conversation. It is out of scope here. See the last section. Do not mix the two jobs.

## How to read this file

| Label | Meaning |
| --- | --- |
| Confirmed | Dale said "Yes. Do this." to the research scope below. |
| Constraint, not closed | He later said not to overrun what is already in the studio. That revises the two-studio idea. He did not pick a replacement. |
| Recommended | Shown to him, including grill round 1. A "yes" would have accepted the recommendation. He did not say yes. |
| Open | Dependent questions that were listed and not asked, plus facts the desktop cannot see. |
| Existing | What the code does today. Do not replace it with a parallel system. |

## What Dale asked for

He asked for a Terraform and policy audit of the gaps in CloudForge, with no coding yet. He wanted the research pulled from the public record, including Context7, and he named:

- Pulumi, and how Cloud Accounts and the cloud SDKs can pull policy information, including tags, and how those policies can be enforced.
- Terraform policy.
- A fast way to add a workflow engine. He named Brainboard's visual pipeline beside the diagram.
- A visual builder in the spirit of n8n: emails, Slack, and other steps connected through the backend.
- Windmill as the reference for a robust workflow architecture.
- JSON Crack, already used in the app, as a way to view policies. He asked whether CloudForge can build its own viewer instead of depending on the installed extension, and he said reverse engineering a public codebase is acceptable. He asked to be told if a repo had to be downloaded. It does not.
- Policy editing and workflow editing as separate studios, not on the architecture canvas.
- The same kind of planning the architecture canvas already had.
- Kestra, for a workflow with a form at the side, using CloudForge's existing design system and forms.
- Azure built-in policies, pulled in.
- Buildship's workflow editor, and n8n's workflow builder, studied for layout. He asked for reverse engineering and for the result to look like CloudForge and to work.
- How the VS Code workbench already hosts studios, how the architecture canvas is its own studio, and how new studios stay independent but still talk to the project.
- Whether policies are project-scoped or architecture-scoped. He said that had to be thought through with no guessing.

He then said "Yes. Do this." to the scope split in the next section, and asked for an implementation fit against the current code, thirty grill questions, and an Impeccable layout pass. He also said not to overrun or overengineer company rules, the policy editor, Cloud Accounts, or Deployment Centre. Fewer steps. One place that pulls cloud-account policies. Reuse the existing forms and the existing sync. Do not add a parallel policy system that overrides those surfaces.

Before he answered the grill, he said to stop, write this spec, push it to main, and leave it.

## Confirmed scope

Dale confirmed this split. A later constraint (below) revises the "two editor tabs" line. That revision is not closed.

- Policy definitions and packs live on the CloudForge project, in the existing `policies/` folder. One library.
- An assignment lives on an architecture: which rules apply, their parameters, the mode, and exemptions.
- An environment override is a parameter value that differs for prod versus dev. It lives on the environment tfvars file that the architecture already has. A later recommendation, not confirmed, was to keep those overrides in `policies/assignments.json` keyed by the tfvars name so the tfvars file stays a Terraform input. That was held grill question 13. It was not asked and not answered.
- A plan check is one plan: that architecture plus the environment being planned. Denied stops deploy. Warned does not.
- Cloud account policies stay account-scoped. They are read into the project library. An architecture does not own them.
- A workflow definition lives in the project library. An architecture picks which workflow runs. A step can require an environment. The workflow does not contain the policy text. "Check policies" calls the same evaluator the plan already uses.
- Two more VS Code editor tabs were in this confirmed scope: Policy Studio and Workflow Studio. They do not mount inside the architecture canvas. Deployment Centre findings open Policy Studio. Resource policy JSON can open the graph in Policy Studio.
- A second free-form node canvas was rejected for v1. The workflow UI is a stage list with a right-hand form.
- A policy graph is CloudForge's own tree walk. The pipeline to study is JSON Crack's: parse, tree, nodes and edges, layout, local click path. The source is Apache-2.0. It was studied, not vendored. Clicking a node selects it and does not steal the view. That is the same camera rule as the architecture canvas.

## Constraint that revises the two studios

After the "yes", Dale said the work must not overrun or overengineer what is already there: company rules, the resource policy editor, Cloud Accounts, and Deployment Centre. Fewer steps. One place that pulls the policies already on the linked cloud account. Reuse the forms and the sync that already exist. Do not add a second policy system that overrides those screens.

This revises the two-studio line in the confirmed scope. He did not answer the revision. Do not collapse the two studios on your own, and do not build two studios on your own. The one-editor recommendation below is the proposed way to satisfy both. It is not approved.

## Hypothesis that was shown and not confirmed

One Governance editor holds the policies already on the linked account plus the project rules CloudForge already checks. Cloud Accounts stays the sign-in screen. The canvas policy dialog stays for a resource's own policy JSON. Workflow is a second segment of that editor, not a second product.

Confidence when this was shown: about 62 percent. Dale did not confirm it.

## Recommended shape (not approved)

These are the recommendations from grill round 1. "Yes" would have accepted each one. None were answered.

1. One editor tab named Governance, with two segments: Policies and Workflow. Not two studios.
2. Cloud Accounts stays sign-in and gains one Governance link. It does not list or edit policies.
3. Governance replaces the manage-policies quick pick and the three Deployment Centre links. `company.json` has one writer.
4. The resource policy editor stays the IAM and Azure Policy JSON dialog. Its graph button opens Governance instead of the `jsoncrack-vscode` command.
5. This slice reads cloud policies. It does not write Azure assignments, service control policies, tag policies, or Google organization policies back to the tenant.
6. The left rail opens on "From this account". The other two groups are the project rules and the open architecture's assignment.
7. Assignments live in `policies/assignments.json`, keyed by architecture id. The architecture file does not grow a policy store. `companyRules.ts` stays the writer for `company.json`. A sibling module would write assignments.
8. The Workflow segment saves an ordered step list. It does not send Slack, email, or a new approval. The existing plan check is the only step that runs.
9. A separate editor webview, view type `cloudforge.governance`, loads the studio bundle with `view=governance` and returns before the canvas mounts. It is not a mode inside `App.tsx`'s canvas.
10. A denied or warned line in Deployment Centre opens Governance on that file and that architecture.
11. An Azure built-in is stored as a definition id plus parameter values. It is not copied into `company.rego`. Rego packs stay the offline check.
12. One saved workflow per project. An architecture uses it or does not. No per-architecture pipeline in this slice.

Held questions, not asked, because they depend on the answers above:

13. Environment overrides live in `assignments.json`, keyed by tfvars name, so tfvars stay Terraform inputs.
14. Hide Remediate until something really fixes a resource.
15. Wire the unused `rule_levels` object so a rule can warn or block on its own.
16. Show Azure `DoNotEnforce` as warn.
17. Exemptions are read-only.
18. Show AWS as three lists: tag policy, service control policy, and Config.
19. Show the Google effective policy after inheritance.
20. The graph is a tree. A click selects. It does not pan.
21. Tags, then Security, then Compute lead the built-in list.
22. Sync stays the one existing button and RPC.
23. A project with no linked account shows one button: Open Cloud Accounts.
24. A project with no `policies/` folder gets today's starter files from `openableRules`.
25. An approval step can be saved and is not executed.
26. Slack and email are not in the saved file yet.
27. Write-back to the tenant is a later explicit confirm.
28. The architecture canvas does not grow policy chips.
29. A denied plan still cannot be deployed. There is no second gate.
30. This slice does not change the Rust service.

## What already exists (do not replace it)

Governance today is a folder on the CloudForge project, a Rego check at plan time, a sync that writes a snapshot into that folder, and a separate dialog for a resource's own policy JSON. There is no policy studio and no workflow studio.

### Project library

`extensions/cloudforge/src/deploy/companyRules.ts` is the only writer of `policies/company.json`, the packs, and the synced `cloud-*.json` / `cloud-generated.rego` files.

- Starter files `company.rego` and `company.json` are copied from `extensions/cloudforge/resources/policies` only when the project has no `.rego` file yet. Existing rules are left alone. That is `openableRules`.
- Packs are copied from `resources/policies/packs/<id>.rego` to `policies/pack-*.rego`. `togglePolicyPack` does not touch `company.rego` or `company.json`.
- Enforcement is `PolicyEnforcement = 'mandatory' | 'advisory' | 'remediate' | 'disabled'`.
- `readCompanySettings` reads only `company.enforcement` and `company.enforce_on_build`. Anything else in the file is preserved by `updateCompanySettings` and ignored by the reader.
- The three packs are CIS Cloud Security Baseline (`pack-cis-baseline.rego`: HTTPS-only storage, TLS 1.2+, Key Vault purge protection, encrypted EBS and RDS, uniform GCP bucket access), SOC 2 Security & Data Protection (blocks public SQL and RDS and static IAM or service-account keys; advises Key Vault RBAC), and FinOps Cost Guardrails (missing owner, environment, and cost_center tags, and very large VM SKUs).
- Commands, registered in `extensions/cloudforge/src/extension.ts`: `cloudforge.deploy.companyRules` (opens `company.json` or the first Rego file), `cloudforge.deploy.syncCloudPolicies`, and `cloudforge.deploy.managePolicies` (a quick pick titled along the lines of "CloudForge Governance Policies & CrossGuard Packs").

`resources/policies/company.json` shape, as shipped:

- `company.enforcement` (starter value `mandatory`)
- `company.enforce_on_build` (starter value false)
- `allowed_regions` (empty list)
- `required_tags` (empty list)
- `default_tags` (empty object)
- `allowed_vm_sizes` (empty list)
- `no_public_storage` true
- `no_remote_access_from_internet` true
- `rule_levels` empty object. Present in the file. Not read by `readCompanySettings`.
- `never_delete`: `azurerm_mssql_database`, `azurerm_mysql_flexible_server`, `azurerm_postgresql_flexible_server`, `azurerm_cosmosdb_account`, `aws_db_instance`, `aws_rds_cluster`, `aws_dynamodb_table`, `google_sql_database_instance`

`company.schema.json` documents `allowed_regions`, `required_tags`, `allowed_vm_sizes`, `no_public_storage`, `no_remote_access_from_internet`, and `never_delete`. It does not mention `enforcement`, `enforce_on_build`, `default_tags`, or `rule_levels`. `additionalProperties` is true on `company`.

`company.rego` is package `main`. Settings come from `data.company`. It denies:

- A region not in `allowed_regions`. It looks at location, region, and zone. `global` is always allowed. A GCP zone matches the region plus `-[a-z]`.
- A missing required tag key. AWS uses the union of `tags` and `tags_all`. Google uses labels.
- A VM size that does not match an `allowed_vm_sizes` glob. Covered fields include Azure Linux and Windows VM size, VM scale set SKU, `aws_instance.instance_type`, and `google_compute_instance.machine_type`.
- Public storage.
- SSH port 22 or RDP port 3389 open from the internet.

An empty list or false turns that rule off. A rule named in a way the file treats as "warn" only warns. The file's own comment says a plan that breaks a deny cannot be deployed.

`remediate` is stored by the picker. No remediate writer was found in `company.rego`. Offering Remediate while nothing fixes the resource is a lying mode. Either implement a real fix path or stop offering it. Do not leave it silently. Wiring `rule_levels` would change behaviour. Do not do either unless Dale reopens this and accepts that change.

### Cloud sync

`cloudforge.deploy.syncCloudPolicies` in `extension.ts` is the only desktop call to the service method `syncCloudPolicies`.

The RPC is `{ workspaceId, provider }` with provider `azure`, `aws`, or `google`. The reply the desktop handles is `status`, `summary` (`policy_count`, `allowed_regions`, `required_tags`, `allowed_vm_sizes`), `files` (`name`, `contents`), and `notes`. Status values the desktop handles: `ok`, `unlinked`, `signInRequired`, `denied`.

`writeSyncedCloudPolicies` only writes names matching `^[a-z0-9._-]+\.(?:json|rego)$`. The comment says snapshots are named `cloud-<provider>.json` and `cloud-generated.rego`.

The quick-pick copy describes the pull as:

- Azure: Azure Policy assignments (allowed locations, VM SKUs, required tags, HTTPS and TLS).
- AWS: AWS Organizations service control policies, tag policies, and AWS Config rules.
- Google: Organization Policy API v2 constraints (locations, storage, SQL, IAM, external IPs).

The desktop says design-time reviews and plans then check the synced rules automatically. The desktop summary only has regions, required tags, and VM sizes. Do not draw definitions, initiatives, exemptions, enforcement mode, or compliance until the service reply actually includes them. Do not invent the cloud calls.

The Rust service is not in this repo. A search of `*.rs` in this workspace for policy only hit an unrelated installer copilot shim. The exact cloud API calls and the exact OPA invocation are unknown here. Do not guess them. Do not edit the Rust service as part of picking up this spec (that was held question 30, not approved, and it matches the standing rule that this repo does not own the service).

### Plan check

The plan contract lives around `deployment.ts` and `planChecks.ts`.

- `PreparedDeployment.status` includes `denied`: a company rule stops it, so there is nothing to approve.
- `rules` is `PlanRules`: `files`, `denied` as `RuleFinding[]`, `warned` as `RuleFinding[]`.
- `RuleFinding` is `{ message, file }`.
- `ruleDiagnostics` maps denied to an error prefixed "Company rule:" and warned to a warning.
- `checkLines`: if there are findings, the tone is warn and the line is "Company rules: N findings". Otherwise it is ok and the line is "Follows the company rules."

Deployment Centre HTML links Edit rules, Sync from cloud, and Packs & mode, and it has a "Stopped by company rules" section. The action union in the Deployment Centre model includes `companyRules`, `syncCloudPolicies`, `managePolicies`, and `openCloudAccounts`.

Two other checks are offline graph checks, separate from Rego. `planReview.ts` has a finding "Resource draft is missing governance tags". `advisorRecipes` has "Add governance tags (environment, managed_by)". The desktop does not evaluate Rego. The service returns `PlanRules`. Quota checks only warn. Company rules can deny.

A denied plan already cannot be deployed. Do not add a second gate.

### Resource policy JSON is a different surface

Do not merge this into company rules.

`policyDocuments.ts` knows which Terraform arguments hold policy JSON (AWS IAM, Azure Policy rule and parameters, GCP `*_iam_policy.policy_data`) and writes edits as `jsonencode(...)` into `terraformExtras`.

`PolicyEditor.tsx` is a dialog on the resource, class `draft-save-dialog policy-editor`, with builder, json, and library tabs. "Open in JSON Crack" calls `onVisualize`. `PolicyDocumentField.tsx` and `ResourceFields.tsx` wire it. `ResourceFields` renders `PolicyDocumentField` when `policyKind` matches. The dialog width in `editor-refinement.css` is `min(920px, calc(100vw - 32px))`.

`canvasPanel.ts` launches `jsoncrack-vscode.start` only if that command exists. Do not depend on the installed JSON Crack extension for a future graph. The resource dialog stays. A future graph button may open Governance instead. That was recommendation 4. It is not approved.

### Cloud Accounts

`openAccounts` in `extensions/cloudforge/src/sidePanel/sidePanel.ts` is Cloud Accounts. The command is `cloudforge.openCloudAccounts`. It lists sign-ins. It does not list policies. Tree views are `cloudforge.account.azure`, `cloudforge.account.aws`, and `cloudforge.account.google`.

Copy in `sidePanel/model.ts` says Azure and AWS keys use Windows Credential Manager, and Google service account keys use Windows DPAPI. Unlinking the default removes its local key. Unlinking an alias removes only that link. Neither action revokes cloud credentials or signs out of the CLI. Secrets stay off the accounts page and away from agents.

`INVALID_STATE` is the sign-in failure kind (JSON-RPC `-32004`). Desktop `safeServiceError` must keep `INVALID_STATE`. There is no cancel or unlock RPC.

Linking copy in `extension.ts` is "Link an Azure subscription to this project in Cloud Accounts". Cloud accounts are per project.

PR 200 (`fXrazor/cloud-accounts-screen`) is an unmerged draft. Do not edit it. Do not assume its layout is on main. Do not design a policy panel that depends on that draft.

### Learning Studio copy

`learning/model.ts` calls this area "Policies & CrossGuard packs" and describes OPA Rego, the four modes, the CIS, SOC 2, and FinOps packs, or a sync from Azure, AWS, or Google. "CrossGuard" is CloudForge's name for the four modes. The packs are OPA Rego. They are not Pulumi TypeScript Policy Packs.

### Environments

`studio/src/environments.ts`: an environment is a tfvars file on one architecture. `environmentName` strips `.tfvars`. `terraform.tfvars` and `*.auto.tfvars` load for every environment. `environmentStatus` reads deployed resources per environment. An environment is not a policy scope today.

### Assignments do not exist

Nothing on disk assigns rules per architecture. Until a file exists, every architecture in a project shares one `company.json`. Say that plainly. Do not invent an assignment file that is not on disk, and do not create one while this spec is parked.

### What the Rego file can actually enforce

Map a cloud pull into `company.json` only for regions, required tag keys, and VM sizes, because that is what `company.rego` enforces. Show Azure initiatives, enforcement mode, exemptions, service control policies, Config rules, and the Google effective policy as read-only "seen, not enforced" until a later slice. The desktop must not pretend the three summary counts are richer than they are.

## Research (31 December 2026)

Citations below are what was read that day. Re-check a page before relying on a limit or an enum in new code. Do not overclaim. Context7 was used for Pulumi (`/pulumi/docs`), Terraform policy (`/websites/developer_hashicorp_terraform_policy`), and Windmill (`/websites/windmill_dev`). Do not call those three again unless a new specific fact is needed.

### Pulumi

Pulumi policy groups split in two. A preventative group runs on preview and up. It sees only Pulumi-managed resources. Mandatory can block. An audit group scans stacks and Insights cloud accounts on a schedule, including resources Pulumi did not create, and it only reports. Enforcement is per policy: advisory or mandatory. Remediation is a separate behaviour. Packs are code (`PolicyPack`).

CloudForge borrowed the four mode names and the CrossGuard label. The engine is OPA. One mode applies to the whole `company.json`. There is no account scan.

### Terraform policy (tfpolicy)

tfpolicy was generally available around Terraform 1.17. A secondary write-up (naviteq) dated that 9 September 2026. HashiCorp's developer docs were the primary source.

Authoring is HCL in `.policy.hcl`, with blocks `resource_policy`, `provider_policy`, and `module_policy`. `enforcement_level` is `advisory`, `mandatory_overridable`, or `mandatory`. The default is `mandatory`. `operations` defaults to create and update. A delete check needs `operations = ["delete"]` and `prior_attrs`. Tests use the `tfpolicy` CLI.

HCP Terraform policy sets target projects, workspaces, or tags. The CLI `-policies` flag is not a server. A laptop apply without the flag skips the file. Sentinel is the older DSL. OPA on HCP Terraform is advisory or mandatory, and mandatory can be overridden by Manage Policy Overrides.

CloudForge authors neither tfpolicy nor Sentinel. Do not switch the engine from Rego to tfpolicy. An optional `.policy.hcl` export is later work, not this slice.

### Azure Policy

The assignments REST API version cited was `2026-07-01`.

`assignmentType`: `NotSpecified`, `System`, `SystemHidden`, `Custom`.

`enforcementMode`: `Default`, `DoNotEnforce`, `Enroll`. Default enforces. `DoNotEnforce` evaluates and reports and does not block. `Enroll` stays off until the scope opts in.

An exemption is a separate object: waiver or mitigated, with an optional `expiresOn`. Compliance is Policy Insights (`PolicyStates`). It is about 24 hours, plus updates on change. It does not come from the assignment list.

Effects named across the pages that were read: deny (a 403 before create), audit, append, auditIfNotExists, deployIfNotExists, disabled, and DenyAction, which one page still called preview. Do not invent a closed list if the pages disagree.

A definition's `policyType`, from the Python SDK names that were read: `NotSpecified`, `BuiltIn`, `Custom`, `Static`. A definition is if/then with one effect, often parameterized. An initiative (a policy set) is what enterprises assign. Examples named in the research were CIS and the Microsoft cloud security benchmark. Microsoft's note: once an initiative is assigned, initiative-level parameters cannot be altered. Set `defaultValue` when defining the parameter.

Companies define high, at a management group, and assign lower. Exclusions are `notScopes`, up to 400. Exemptions are the separate object, tracked as Exempt. Those are different things.

The CloudForge sync summary only keeps allowed regions, required tags, and allowed VM sizes. It does not show definitions versus initiatives, scope, enforcement mode, exemptions, or compliance.

### AWS

Keep the three mechanisms apart. Do not rewrite a service control policy as a Rego tag check.

- A tag policy sets keys, allowed values, and `enforced_for`.
- A service control policy is a permission ceiling. It is not resource configuration.
- Config is detective. It runs after the fact.

The Terraform AWS provider argument `tag_policy_compliance` (provider 6.22 or newer, Terraform 1.8 or newer) validates at plan and apply. It needs `tag:ListRequiredTags` and the environment variable `TF_AWS_TAG_POLICY_COMPLIANCE`. The effective policy call is `organizations:DescribeEffectivePolicy`. Org-wide compliance uses `tag:GetComplianceSummary` and `tag:StartReportCreation`. Tag policies do not cover every service.

Sources named that day: the AWS blog post of 27 April 2026, "Shift-Left Tag Compliance", and the Organizations tag policy docs as dated 31 December 2026.

Later, when an account has a tag policy, set the provider's `tag_policy_compliance`. Not in this parked slice.

### Google Cloud

Organization Policy API v2: list constraints, list policies on an organization, folder, or project, and `getEffectivePolicy` for inheritance. Custom constraints are a separate resource. The CloudForge quick-pick text only names locations, storage, SQL, IAM, and external IPs.

### Windmill

The flow editor is `frontend/src/lib/components/flows/FlowEditor.svelte`, with state in `flowState.ts`. Flow inputs are JSON Schema and generate a form. A step input is static, templated with `${}`, or dynamic JavaScript. An approval suspends until a resume HTTP call. The worker is released while it waits. The flow document is OpenFlow JSON.

Licence: the backend and frontend are AGPLv3. Enterprise snippets are proprietary. The Python, Deno, Go, and PowerShell clients, and the OpenAPI and OpenFlow spec, are Apache-2.0. Do not vendor the server.

### Kestra

Docs: `https://kestra.io/docs/ui/flows`. `Topology.vue` in `kestra-io/ui-libs` uses Vue Flow. The Edit tab opens panels side by side: Flow Code (YAML), No Code (blocks plus a form, and the form and the source stay in sync), and a Topology DAG. Selecting a block opens a form. The "/" key inserts a task. This is the reference for a graph plus a form. It is not a second infrastructure canvas.

### n8n

The canvas is Vue Flow under `packages/frontend/editor-ui/src/features/workflows/canvas`. `NodeDetailsView.vue` is the configuration UI. A 2025 "focus panel" experiment, flag `ndv_in_focus_panel`, puts parameters on the right and keeps the canvas visible. The licence is Sustainable Use (fair-code, not OSI). Study the side form. Do not copy Vue components. Do not embed n8n.

### Buildship

Docs only, at `docs.buildship.com`. No source was available. The documented shape is a trigger, an Inputs node, logic nodes, and an Outputs node. No pixel reverse engineering unless Dale opens a signed-in session and asks for it.

### JSON Crack

The monorepo licence is Apache-2.0. The repo name used in the research was `jsoncrack-monorepo`. It uses pnpm and Node 24 or newer. The pipeline is: parse JSON, walk to a tree, flatten to nodes and edges, layout. Layout was historically reaflow or elk. Version 4 laid out in a web worker. Version 5 extracted `packages/jsoncrack-react`. Draw only the nodes that are visible. A click shows the JSON path. All of that is local. `jsoncrack-react` on npm is Apache-2.0.

The recommendation, not approved: a small tree of CloudForge's own, so the nodes use CloudForge colours and a click does not pan, matching the architecture canvas. Vendoring later with a NOTICE file is allowed. Do not depend on the installed `jsoncrack-vscode` extension. Dale does not need to download the repo.

The reverse-engineer-anything skill says to skip that skill for ordinary source-repository reading. It was not run, and that was the right call. Reading the public source was enough.

### Brainboard

Brainboard is a visual designer that generates Terraform or OpenTofu, plus a separate visual pipeline: init, security scan, cost, plan, approval, apply, with email, Slack, and Teams. CloudForge already has the architecture canvas and generated Terraform. The gap that was discussed is the pipeline beside the diagram.

A price list from an iTechGuides review (free, Pro at $99, Enterprise) is secondary. Do not state it as the current price without a fresh check. Do not put prices on a CloudForge canvas or form.

### Workflow steps that were discussed

The step types named for a v1 file were: Check policies, Approval, Slack, Email, Plan, Apply. A condition on a step ("when the environment is prod") comes before any branch canvas. Store the workflow as JSON with the project. The discussed runtime was the existing Rust service, on save, plan, apply, and drift. An optional outbound webhook would let a step point at the user's own n8n or Windmill.

Grill recommendation 8, not approved: the first slice saves the step list and does not run Slack, email, or a new approval. The only step that runs is the plan check that already exists.

## Studios are separate webviews

The VS Code workbench is the shell. CloudForge studios are separate webviews. They share the project and talk by commands. They must not share one canvas.

Confirmed registrations from the research:

- The architecture canvas is `window.createWebviewPanel('cloudforge.architectureCanvas', …)` in `canvasPanel.ts` `ensurePanel`, with `retainContextWhenHidden` and the media root.
- Also present: `cloudforge.modules`, `cloudforge.finopsDashboard`, `cloudforge.providerLibrary`, `cloudforge.restoreCenter`, the learning panel, the project graph, `cloudforge.projectGallery`, and custom editors `cloudforge.projectFile`, `cloudforge.projectPackage`, and `cloudforge.sketchFile`.
- Document tabs include `cloudforge.documentLibrary` and the page editor.
- The side panel Cloud Accounts command is `cloudforge.openCloudAccounts`.

`App.tsx` reads `location.search` for a sample and `location.hash` for hub-spoke, estate, globe, and estate-large. It does not have `view=governance`. A new mode inside `App.tsx` would mount the canvas underneath. Avoid that. Recommendation 9 was a separate webview that returns before the canvas mounts. Not approved. Not created.

## Layout that was drawn (not approved)

Operate mode. The incumbent chrome is the visual system. This is not a new visual world. There is no `PRODUCT.md` and none was written. Do not invent one. Do not run Impeccable doctor unless Dale asks. Do not change Mona Sans. Do not restyle the side-tab violet border. A missing `DESIGN.md` does not make this greenfield. The code and the assets are the authority.

The sketch:

- An editor tab titled Governance.
- Segments: Policies and Workflow.
- The account name, and a link Open Cloud Accounts.
- A left rail with three groups: From this account, This project, This architecture.
- The centre is the policy graph, or the workflow step list.
- The right side is a form, using the field controls that already exist.
- Accent violet `#8B5CF6`.
- No prices.

Impeccable context was run against `extensions/cloudforge/studio/src/PolicyEditor.tsx` on 31 December 2026. The result was `NO_PRODUCT_MD`, `BUILD_INIT_REQUIRED` before a new surface, `SCOPED_EXISTING_ALLOWED` for a narrow refinement, `EXISTING_VISUAL_SYSTEM`, and `CONTEXT_STALE` because the hook is not installed at `.codex/hooks.json`. That finding stays as it is. Do not repair it as part of this spec.

## How it would fit (a sketch, not a build list)

If Dale reopens this and accepts the recommendations, the fit that was described is:

- `companyRules.ts` remains the only writer of `policies/company.json`, the packs, and the synced cloud files.
- `cloudforge.deploy.syncCloudPolicies` remains the only call to `syncCloudPolicies`. The UI shows the three counts the reply already has.
- Plan findings stay `rules.denied` and `rules.warned`. Each finding is a message and a file. Denied already stops Deployment Centre.
- `PolicyEditor.tsx` keeps writing `jsonencode(...)` into the architecture.
- Cloud Accounts stays `openAccounts`. It does not grow a policy list.
- The architecture canvas view type stays `cloudforge.architectureCanvas`.
- Files that were named and not created: a new webview host beside `canvasPanel.ensurePanel`, an early return in the studio bundle when `view=governance`, and an assignments helper beside `companyRules.ts`.

Do not create those files while this spec is parked.

## Explicit non-goals

- Do not build Policy Studio, Workflow Studio, or a Governance editor from this file alone.
- Do not add a second policy engine, and do not switch Rego for tfpolicy, Sentinel, or Pulumi Policy Packs.
- Do not write Azure Policy, service control policies, tag policies, or Google organization policies back to the tenant.
- Do not vendor Windmill, n8n, Kestra, or Buildship. Do not embed them.
- Do not depend on the installed JSON Crack extension.
- Do not put workflow nodes on the architecture canvas.
- Do not grow policy chips on the canvas.
- Do not add a second deploy gate.
- Do not edit the Rust service from this repo.
- Do not edit draft PR 200, and do not design against its unmerged layout.
- Do not show prices.
- Do not silently keep Remediate if it still does nothing. Also do not remove it until Dale accepts that change.
- Do not wire `rule_levels` until Dale accepts that behaviour change.

## Unknowns that must stay unknown

- The Rust source of `syncCloudPolicies` and of the Rego evaluator. They are not in this workspace.
- Whether `rule_levels` or `remediate` is implemented in the service even though the desktop reader and `company.rego` do not use them.
- Live Policy Insights compliance numbers. No desktop call was found.
- Buildship's pixels.
- The layout of unmerged PR 200.
- Dale's answers to the grill.
- Whether environment overrides belong in the tfvars file (the confirmed sentence) or in `assignments.json` keyed by tfvars name (held question 13).

## Out of scope: studio form overflow and sensitive variables

In the same conversation, after he said to park this spec, Dale pointed at a Google Cloud `compute_instance` inspector (`compute_instance_1176-copy`, region `europe-west2`, machine type `e2-micro`, boot disk block). The form spills out of the inspector instead of wrapping. The purple "Create sensitive variable" control on `disk_encryption_key_raw` and `disk_encryption_key_rsa` was the example. He does not believe that button is a safe way to create an encryption key, and he asked how a secret stored in Windows credentials moves to another computer, an install, or a deploy.

That investigation is a different task. Do not start it from this spec, and do not "fix" it while implementing governance. The screenshot from 31 December 2026 shows the boot disk fields, the warning "Changing this may stop the instance", "Load live machine types (europe-west2)", and the footer "Show field" / "Save anyway" for the alternative set `params, kms_key_self_link, mode or source`.

## Picking this up later

1. Read this file before writing any governance code.
2. Ask Dale to reopen it. Until he does, stop.
3. If he reopens it, resume the grill at question 1. A yes accepts that recommendation. Do not ask a later question that depends on an earlier one until the earlier one is answered.
4. The two-studio sentence and the one-editor recommendation are both unresolved. Do not pick one in code.
5. Re-check any cloud API page before copying an enum or a limit into code.
6. Leave the studio form and the sensitive-variable question on their own branch.
