# CloudForge user guide: index and sources for the documentation hub

Dale, 27 December 2026: a proper documentation hub that explains how to use CloudForge comes later. Until then this page lists everything it can be built from, so nobody has to search. It is the one place to start.

**Keep it current.** A change that a user notices adds or changes a guide in this folder, and its line here. `test/userGuide.test.ts` fails when a guide is missing from this page or a link in the guides is broken.

## Guides that are ready

Written for people who use CloudForge. The hub can take them as they are.

| Subject | Guide |
| --- | --- |
| Resource forms | [Build names and values with the expression editor](expression-editor.md) |
| Projects | [The project file](project-file.md) |
| Projects | [Sharing projects and architectures](sharing-projects.md) |
| Projects | [Protected packages](protected-package.md) |
| Projects | [Deleted projects](deleted-projects.md) |
| Documents | [Project documents and work](project-documents.md) |
| Cloud | [Import from the cloud](import-from-the-cloud.md) |
| Cloud | [Changes made in the cloud](cloud-changes.md) |
| Deploying | [Check a plan before you deploy it](check-before-deploying.md) |
| Deploying | [See what a deployment changes](deployment-changes.md) |
| History | [Saving, history and restore](restore-center.md) |
| AI | [The chat](the-chat.md) |
| Access | [SSH keys and passwords](ssh-keys-and-passwords.md) |
| Access | [Identity & Access in Studio](../identity-and-access.md) and its [role reference](../identity-role-reference.md) |

## Guides still to write

The last column is the best source there is now. "Checklist" is a test checklist in the project's files: its steps say what to press and what should happen, so a guide can start from it.

| Subject | Guide | Source |
| --- | --- | --- |
| Start | Install, first project, first design | Checklists `start-flow`, `startup-screen` |
| Start | Quick sketch | Checklist `new-sketch` |
| Canvas | Add, connect and arrange blocks | Checklists `quick-add`, `plus-handles`, `container-follow` |
| Canvas | Drawing, diagrams, slides, database diagrams | Checklists `miro-editing`, `diagram-resize`, `erd-panels-refresh` |
| Canvas | Focus and Zen Mode | Checklist `focus-and-zen` |
| Resources | Fill in a resource, use an existing one | Checklists `resource-forms`, `form-region`, `test-vm-quick-start` |
| Resources | Variables, secrets and environments | Checklists `variable-inputs`, `environment-state` |
| Resources | Providers and working offline | [offline-provider-management-spec.md](../offline-provider-management-spec.md), checklist `project-bundle` (providers) |
| Templates | Template Library | [template-library-2.md](../template-library-2.md), checklist `template-library-3` |
| Learning | What a block is, "Explain this design" | [Dictionary README](../../../extensions/cloudforge/src/learning/plainWords/README.md), checklist `plain-words` |
| Learning | Quizzes, labs and exam questions | [agent-and-quiz-studio.md](../agent-and-quiz-studio.md), checklist `quiz-agent-studio` |
| AI | Agent settings, Studio AI and CloudForge Agents | [agent-and-quiz-studio.md](../agent-and-quiz-studio.md), checklists `ai-three-surfaces`, `studio-ai-apply` |
| AI | The project graph | Checklist `project-index` |
| Cloud | Link a cloud account | Checklist `studio-fixes-7z870h` |
| Deploying | First deployment, run history | Checklists `first-deploy`, `run-history` |
| Costs | Cost dashboard | Checklist `finops` |

## Facts the hub can read instead of copying

| What | Where |
| --- | --- |
| Every kind of block: name, short explanation, whether you need it | `plainWords(type)`, `plainWordTypes()` |
| Its official Microsoft, AWS, Google Cloud or Kubernetes page and a sentence from it | `officialPage(type)`, `officialPageTypes()` |
| Its Terraform page | `terraformPage(type)` |
| Every template: summary, story, deployment guide | `service/templates/builtin` in cloudforge-backend, and `templates` in cloudforge-templates |
| Every command and setting, with its text | `contributes` in `extensions/cloudforge/package.json` |

The functions are in [plainWords.ts](../../../extensions/cloudforge/src/learning/plainWords/plainWords.ts). They use no VS Code and no network, so a website build can call them with Node.

## Rules for the hub

- File names and headings in this folder are addresses. Do not rename them without leaving a link behind.
- One guide per task, in the words the app shows on its buttons.
- For cloud facts, quote the provider's own page and link to it. For settings, link to the Terraform page.
- Technical notes, handoffs and plans in `docs/cloudforge` are not user documentation. Some describe an older state, so check the app first.
