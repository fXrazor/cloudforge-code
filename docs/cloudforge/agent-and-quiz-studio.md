# Agent Studio and Quiz Studio

Dale's direction of 23 December 2026: replace what needs replacing, keep what is needed. On 24 December Dale split the AI into three places that share one conversation store, one set of models and one library:

- **AI Studio in the workbench**: chat, learning and quizzes.
- **Studio AI on the canvas**: the same chat beside the design it builds.
- **CloudForge Agents**: a window of its own, opened from the title bar, for several agents at once.

The name Orca is not shown to users; licence notices keep it. It is the ground on which CloudForge later becomes a place for DevOps work.

## What stays, what is extended, what is replaced

Written before the first change to the panel. A change that touches a row marked "Keep" needs a reason here first.

| Part | Decision | Why |
| --- | --- | --- |
| Design with AI: brief, questions, preview, planner, builder, reviewer (`guidedDesign.ts`, `guidedFlow.ts`) | Keep | The only path that goes from a plain brief to a checked proposal. Nothing in Orca does this. |
| One pending proposal, confirmed by the user, source files unchanged until then | Keep | The safety rule of the product. |
| Direct Claude Code and Codex calls without tools (`nativeModels.ts`) | Keep | Used by the guided design. Agents with tools live in the CloudForge Agents window. |
| Chat, history, fork, rewind, queue, exam questions (`aiStudio.ts`, `aiStudioModel.ts`, `examQuestion.ts`) | Keep | The Chat tab. It is also the tutor beside a quiz. |
| Comments on the canvas and model edits after Apply (`canvasComments.ts`) | Keep | Agents and people use the same comments. |
| Model bridge: provider keys stay in CloudForge (`modelBridge.ts`) | Extend | CloudForge Agent in the CloudForge Agents window gets its models through it too. |
| Context graph grants (`issueMcpGrant`) | Extend | A grant can now also allow live edits. Off until the user turns it on. |
| Rules for a coordinated run: owned run, one ready role at a time, checked receipts (`OrcaRun` in `orca.ts`) | Keep | Codex's checks are stricter than Orca's own defaults. |
| The connection behind "Coordinate with Orca" (`localOrca`) | Replace | It needed a separately installed and open Orca. It now uses the server that ships with CloudForge, and falls back to an installed Orca. |
| Quiz questions, sources, scoring, growth areas (`learning/quiz.ts`) | Replaced 24 December | Dale: the built-in questions are too basic. No bank ships with CloudForge. The connected model writes new questions (`learning/questionWriter.ts`), or reads them out of a PDF. |
| The quiz card between chat messages (`quizFlow.ts`, `learning/quizView.ts`) | Replace | Too narrow for a scenario with tables. The Quiz tab takes over, and every "Quiz" button opens it. |
| AI Studio in an editor tab and beside the canvas | Keep | The same panel, wider. |

## Where things are

| What | Where |
| --- | --- |
| Quiz tab: flow, page, question | `extensions/cloudforge/src/aiStudio/study*.ts`, `src/learning/study.ts` |
| New questions from the model, for a certification, a topic, a lab, the open architecture or a document | `src/learning/questionWriter.ts` |
| Checking an answer key against official pages | `src/learning/studyCheck.ts` |
| A question as an architecture on the canvas | `src/learning/studyLab.ts` |
| Reading documents, banks, sessions, marking, certifications | service `src/study/` (cloudforge-backend) |
| CloudForge Agents window: server, architectures, live switch | `src/aiStudio/agents*.ts`, opened by `openAgents` in `aiStudio.ts` |
| Building in one call | service `src/live/build.rs` (`cloudforge_build`) |
| The library in memory, with references | service `src/knowledge/recall.rs` (`cloudforge_recall`, `recallLibrary`), `src/aiStudio/library.ts` |
| The design drawn while the model writes it | `src/ai/toolInput.ts`, `src/aiStudio/buildDraft.ts`, `studio/src/BuildDraftView.tsx`; for CloudForge Agents also `follow` in the engine plugin's `door.ts` (step `write`) and `AgentDrafts` |
| What CloudForge does before a model gets the message | the engine plugin's `door.ts`, `src/aiStudio/directBuild.ts` (steps `begin`, `plan`, `write`, `land`, `end`), service `src/knowledge/recall.rs` |
| The pages and the diagram that go with a design | `src/aiStudio/designPapers.ts`, `src/documents/index.ts` (`addPapers`, `withdrawPapers`), skill `cloudforge-documentation` |
| Live edits of several agents | service `src/live/` |
| Agent marks on the canvas | `src/canvas/protocol.ts` (`CanvasAgents`), `studio/src/AgentMarks.tsx` |
| The index of a project, open points, groups, the record of the work | service `src/project_index/`, `src/work_journal.rs` |
| Several architectures by one agent | service `src/own_projects.rs`, `src/mcp_grants.rs`; `architectureIn` in `src/aiStudio/buildDraft.ts` keeps them off the open canvas |
| The project graph in the activity bar | `src/projectGraph/` (errors and warnings: `checks.ts`), `studio/src/projectGraph/`, drawn by `studio/src/documents/PageGraph.tsx`; service `src/project_index/picture.rs` |
| CloudForge Superpower | cloudforge-agent `packages/cloudforge-context/src/superpower.ts`, `packages/cloudforge-plugin/skills/` |
| Whole projects in parts | cloudforge-agent `packages/cloudforge-plugin/project.ts`, service `src/live/parts.rs`, drawn by `buildDraft.ts` |
| OpenRouter: models, prices, routing | `src/ai/openRouter.ts` |
| Agents a person adds | `src/aiStudio/ownAgents.ts`, cloudforge-agent `packages/cloudforge-plugin/own-agents.ts` |
| CloudForge Orca: the server and interface behind the CloudForge Agents window | fXrazor/cloudforge-orca, `ORCA_EDITION=cloudforge` |

Paths under `src/` without a repository are in `extensions/cloudforge`.

## Decisions

1. **Orca's own server and interface, no rewrite.** Orca (MIT) already has terminals, worktrees, task graphs and knows how to start Claude Code, Codex and other command line agents. A copy in Rust would repeat that work and then have to follow every change. CloudForge ships its server (`orcad`, Node) in `cloudforge-agents` and shows its web interface in the CloudForge Agents window. The server runs beside the application, so agents keep working when that window is closed. The window shows nothing of CloudForge's own around the interface (Dale, 24 December): live editing, Restore Center and Stop are in its tab row. It takes the colours of the workbench theme (`THEME_COLORS` in `agentsView.ts`, `edition-host-theme.ts` in Orca).
2. **OpenCode is CloudForge Agent.** It runs in the CloudForge Agents window under the file name Orca knows (`opencode2`), with CloudForge's plugin, rules and connected models.
3. **Agents edit through typed operations, not files.** `cloudforge_live_edit` names one block and what changes in it. The service applies it to the file as it is at that moment, checks the whole design and writes only when the file is unchanged since it was read. Claims keep two agents off one block. Each batch is a restore point.
4. **Live editing is a switch per architecture and per run**, asked for in a native dialog. Off means proposals, as before.
5. **Answer keys stay in the service.** The page and the model get a key only after an answer, or after the exam is handed in. That is why the exam cannot leak through the page source or the tutor.
6. **PDFs are read in a child process** with a memory limit, a time limit and almost no environment (`src/study/pdf.rs`, on the MIT library `pdf-extract`). There is no OCR: a scanned document is refused with an explanation.
7. **Possible connections are drawings.** The Terraform of a practice architecture holds only what is true. Candidates are design connections that look the same before the answer.
8. **No automatic layout presets.** Dale removed automatic layout on 21 December because it moved finished work. New resources take a free place, a saved layout is never moved, and Tidy up works on a selection.
9. **The Superpower is data plus a small router.** Workflows and skill contracts are JSON next to the skills. Choosing uses words, not a model. One step is in context at a time.
10. **No new database.** Banks, sessions and progress are JSON files in CloudForge's own folder, written atomically.

11. **Every tool has its own name for the model.** OpenCode puts plugin and MCP tools behind one tool, `execute`, for which the model writes a JavaScript program. CloudForge's engine config denies `execute`, so the tools are offered directly. Small models can use them, and AI Studio sees which tool ran, which it needs for the change card, the quiz and the labels. OpenCode's own session, machine, automation and artifact tools are denied too.
12. **A model on this computer gets fewer tools.** The bridge leaves out what the chat does not need (`localTools`), which cuts the first request from about 43,000 to 24,000 characters. An agent that edits files itself keeps everything. Ollama is called through its own `/api/chat`, because only there can CloudForge ask for a context large enough for the request; its OpenAI address refuses anything over 4,096 tokens.
13. **Whatever an agent waits for is in the chat.** Permission requests, questions (`question` tool) and changes sent for review are cards. A helper agent's requests appear in the chat that started it. When the turn ends, open cards close.

14. **A design is one model call.** Time goes into model turns, not into CloudForge's tools. What the model needs (the brief, fitting library entries) goes with the first message, and `cloudforge_build` takes all blocks at once, merges them, adds the provider setup and checks the result. `cloudforge_submit_proposal` stays for rewriting complete files.
15. **The library is referenced, not copied out.** Every template, saved architecture and block has a reference: `design:<id>` or `block:<id>/<address>`. The model names it in `use`, and the service puts in the block with what it needs. The model writes only what differs. The index is built in the service when it starts. There is no second process for it, because the service already runs beside the application.
16. **A draft is a drawing.** The blocks a model is writing are drawn over the canvas and are not part of it. Nothing reaches a file before the change itself lands or a person says yes to it (decision 33).
17. **Provider schemas stay in memory** (8 documents, checked by size and time). This saves 20 to 130 ms a call. It is not what made building slow.
18. **A chat never talks about connections.** Claude Code and Codex sign-ins on the computer are used without asking. The engine reads Codex's file again every few minutes, keeps only the short-lived access token with its other sign-ins, and never uses the refresh token. Everything else about sign-ins, models and faults is on the page Agent settings, and a chat shows one button to it when nothing can answer.
19. **The canvas changes only on request.** Enter in the canvas bar sends a message. What can be drawn without AI is offered, and drawn on a click.
20. **A permission is asked once.** Which models may read an architecture is remembered per architecture and model in the workspace, and one command takes it back. Where a model has it, the engine starts with the architecture.
21. **An agent's change stays until it was seen.** The marks on the blocks fade after 15 seconds. The list of changes stays until the person closes it, and the code view marks the changed lines against the code before.
22. **The model writes questions, CloudForge decides which to keep.** The model gets official pages, or passages of the person's document, and must give the sentence that settles each answer. The sentence has to be on the page, and the model has to reach the same answer again without seeing its key. Questions without a page are kept only when marked as the model's own view.
23. **The quizzes inside template packages are left in the files** ("leave the templates"), but the app no longer shows them.
24. **A large project is written in parts, at the same time.** The Architect plans the parts and names every block. One Builder per part writes only its own blocks, and one last call joins them. Time then depends on the largest part, not on the whole. One change comes out, with one Apply.
25. **Builders are not helpers of the chat.** A helper session in OpenCode reports back into the chat and can wake one that was stopped. Builders are sessions of their own that carry the chat's id, end as soon as their part is kept, and are removed.
26. **A mistake costs only its block.** After a refused design the model sends the wrong blocks again, not everything. The service keeps the rest.
27. **OpenRouter's list is read, not written into the code.** Models change every week. The person sees prices, and only providers that keep nothing are used unless they decide otherwise.
28. **An agent file cannot give itself rights.** It can switch tools off, never on, and its model is not used.
29. **Asking for a design with nothing open** offers a new architecture (or project), and the request waits in its message box. It is not sent by itself, because the person has not agreed yet that a model reads that architecture.
30. **CloudForge Orca is the name of our fork.** In the app it stays "CloudForge Agents". How to extend both forks: [extending-our-agents.md](extending-our-agents.md).
31. **Ideas from tldraw and Vercel's v0, not their code.** tldraw's SDK is not open source and needs a licence in a product, so nothing of it is copied or added. What they do and where CloudForge does it:

| Idea | In CloudForge |
| --- | --- |
| An agent acts through a fixed list of checked actions (tldraw) | `cloudforge_build`, `cloudforge_live_edit` and the canvas abilities behind `cloudforge_live_canvas` |
| Each action shows while the model still writes (tldraw) | The draft over the canvas, for every provider |
| The agent sees what the person looks at (tldraw) | The open architecture and the blocks a message names go along with it (`chatContext.ts`, `door.ts`) |
| Facts are looked up before the model writes (v0) | One checked block of each resource type the message names (`examplesText`), whole designs for large requests |
| A small model corrects known mistakes (v0) | Rules in the service without a model: provider setup, known old forms, every argument checked against the provider's schema. No model was trained |
| A quick model for small edits (v0) | Not needed so far: another VM size takes about 2 seconds with the ordinary model |

32. **A design comes with its papers, written after the build.** The model writes the pages as text at the end of its answer, not through a tool: the resources are on the canvas first, no turn is added, and models that call tools badly can do it too. CloudForge files them only when the change is applied, and Undo takes them back unless somebody changed them.
33. **An agent asks, it does not point at a button.** A change that takes nothing out lands by itself, with Undo. Any other one is a question: in the chat, where a plain yes or no answers it without a model, and in a dialogue on the canvas that stays until it is answered. In CloudForge Agents a yes makes the agent call `cloudforge_apply_change`. The service only notes that yes, and the desktop carries it out the way its own button does. In the Studio chat the desktop also checks that a message came after the change, so a model cannot make up the yes. In CloudForge Agents it cannot check that; every change can be undone. Agents that a person connected themselves may only suggest.
34. **One set of sign-ins.** The Studio chat and CloudForge Agents use the accounts of this computer: the same Claude Code sign-in with the connection settings of its `settings.json` (gateway, key, Bedrock, Vertex), and the Claude account chosen in CloudForge Agents (`agents/claude-profiles/selected-host`). Only the settings of the two surfaces differ. The chat never asks for a command: when an account is not signed in it goes on with another connected model, or offers the agent settings. A separate Codex account chosen in CloudForge Agents is not followed yet.
35. **The engine checks a design, not only its arguments.** A provider schema says that an argument is allowed. It does not say that five machines cannot share a network card, that a storage account has no dashes in its name, or that the person asked for five. That knowledge is in the service (`service/src/design/`), so it holds for every agent and every model.
36. **A mistake is told once.** An agent that sends the same design again means it, and gets a warning with it. Otherwise a rule that is wrong in one case would stop the work for good.
37. **Agents are told what is hard to read; they do not have to see it.** A model reads coordinates badly. `boardQuality.ts` measures overlaps and gives the edit that fixes them.
38. **The index of a project is made by the service, not written by agents.** An index that agents keep up can be forgotten or wrong. `service/src/project_index` makes it from the files, the pages, the proposals and the live edits, so it is right for every agent, also after an edit by hand. Agents write one thing that cannot be read from files: why, as a page that names the blocks by address.
39. **An agent makes the architectures it is asked for, and reaches no others.** "Build 5 projects" gives five new architectures in the open project (`cloudforge_new_architecture`). Its access grows by exactly those. What it made and the person has not touched is written at once, because nobody's work is in it; after that its changes wait for the person as everywhere. Agents that a person connected themselves do not get this.
40. **The record of the work lies with the work.** Who built what, what waits and what was turned down is in `.cloudforge/work.jsonl` of each architecture, so it is there on another computer too. One line for each piece of work, so that Git can merge two copies.
41. **One graph, not one for code and one for pages.** The Terraform, the pages, the notes on the canvas and the links between them are one index. Agents ask it with `cloudforge_explore`; the person sees the same one in the Graph view of the activity bar. Two graphs would cost twice and disagree. The view reads it only while it is visible, and its To improve list is the same list of open points that agents get.
42. **The graph is drawn by our own code, not by a library.** Measured on 27 December 2026 in Chromium without a graphics card, 1200 by 800, in frames a second at 1,000, 4,000 and 20,000 items: our earlier drawing 62, 62 and 21; our own rewritten 64, 63 and 58; sigma.js 4.1 23, 8 and 2; cosmos.gl 3.6 40, 24 and 9; force-graph 1.52 62 at 4,000 and 22 at 20,000; Cytoscape 3.35 with WebGL 14 at 4,000 and 5 at 20,000. The WebGL ones are much faster with a graphics card than here, but this has to be smooth on a laptop and in a remote window too, and none of them has the areas, the names by zoom and the way between items. cosmos.gl draws no names, and Cosmograph may not be used commercially. Look again when a project has far more than 20,000 items: sigma.js (MIT) is the first one to try then.
43. **2D and 3D are one graph, drawn by the same code, and 2D opens first.** A camera places the dots of a flat or a deep layout on the same canvas, so everything the graph can do works in both, and three.js is not loaded for it. Measured on 27 December 2026 in Chromium without a graphics card, 1200 by 800, in frames a second: flying through 4,000 items 49 and through 20,000 26, 18 while 20,000 settle in 3D; 2D 54 while moved with 20,000. 2D stays first because names overlap less in it. One flies through 3D and does not jump: [people searched faster that way](https://research.monash.edu/en/publications/evaluating-navigation-techniques-for-3d-graph-visualizations-in-v/), in headsets. Direct neighbours are lit and there is a small map, because [people inside a graph](https://arxiv.org/pdf/2109.09547) preferred the first and asked for a look from outside. A [study on motion and depth](https://scholars.unh.edu/ccom/355) found that a moving picture with depth helps to follow links, and a [later one](https://ar5iv.labs.arxiv.org/html/2207.11586) fewer errors on ways of two to four steps, again in headsets.
44. **Every way of changing a design has the same checks.** Until 27 December only `cloudforge_build` had them, and it compared with the changed files alone, so a new subnet could overlap one in another file. Live edits and proposals are checked too now, against the whole design.
45. **TFLint checks values, and it is the person's own copy.** Terraform accepts a machine size that does not exist; TFLint knows the lists of Azure, AWS and Google Cloud. A part of TFLint is under the Business Source License, so CloudForge does not ship it: "Set Up TFLint" lets winget install it and TFLint fetch its rules. The desktop runs it after every change (`src/lint/tflintSetup.ts`), the service on what an agent is about to write (`service/src/lint.rs`). Both use CloudForge's own configuration, without three rules that are noise on a design: on the 50 built-in templates it then reports nothing. Its errors are told to an agent once (36), because its lists can be older than the cloud.
46. **What an agent carries is shown and can be switched off.** Every message to a model repeats the rules and the description of every tool, about 9,000 tokens, before anybody says a word. "Skills and tokens" in the agent settings (`aiStudio/agentParts.ts`) draws that as one bar and lists every installed skill and tool, on or off. The choices are in `agent-choices.json` beside the other AI data. The engine reads the file again before each message, so a switch counts in the middle of a conversation, in the Studio chat and in CloudForge Agents. Reading the design, building and the checks cannot be switched off. Sizes are estimates from the engine (four characters to a token); before the first message the page shows measured usual sizes and says so.
47. **A skill costs nothing until it is read.** Its name is not even in the prompt; `cloudforge_skill` lists them. So a skill is switched off to keep an agent from using it, and a tool to save tokens. The page says which is which.
48. **Rules are told once.** The service gives its rules to every MCP client, and the engine has them in its prompt already. The engine names itself `cloudforge`, and the service then leaves them out. Other clients, such as Claude Code, get them as before. `home_memory` of OpenCode is off: it cost 422 tokens in every message, and once a day it sent parts of the conversations of all projects to a model without being asked.
49. **A proposal is the whole file.** The canvas saves with `focused_save`, which keeps blocks the new text leaves out, because the canvas may not know them. Proposals went the same way, so a block an agent took out stayed in the file while the chat said it was done. `applyProposalGuarded` now sends `baseContents`, the text the new one was written from; when the file on disk still equals it, the new text is taken exactly. A starter design only adds, so the service joins it with the file first (`learning::added_to`).
50. **The AI starts behind everything else, before anyone asks.** When the startup steps are done, or after 30 seconds, the engine starts and then CloudForge Agents. One after the other: the agents get the sign-ins that the engine finds, and the computer is not busy with both. Getting ready lists the open architecture in CloudForge Agents and does no more. It shares nothing with an agent, opens no chat, loads no local model and sends nothing to a model; those still wait for the person. With less than 2 GB of memory free, in a folder that is not trusted, or with `cloudforge.aiStudio.startInBackground` off, everything starts when it is opened.
51. **One server for all windows, and any window can take it on.** Windows that open together start it at the same moment. The later ones join the first. A window that joined looks every 5 seconds whether the server is there, and starts its own when the window that ran it was closed. The engine of the Studio chat belongs to one architecture, so each window has its own.
52. **CloudForge asks the providers which values they accept, and checks them itself.** Dale chose this on 27 December instead of building on TFLint. A provider's schema says that a setting is text, not which texts are allowed, but the provider says so when it refuses one. `service/scripts/accepted_values.py` in cloudforge-backend writes a block of every resource type with values nobody accepts, lets `tofu validate` ask the signed providers, and keeps their answers: 14,428 arguments of 2,508 types with their lists, limits, lengths, ARNs and address ranges. Machine sizes come from Microsoft's documentation and SDK and from Amazon's SDK. No code, list or text comes from TFLint; its rules were only compared with ours afterwards. TFLint stays an optional extra behind "Set Up TFLint", and CloudForge no longer offers it by itself. Compared: of TFLint's rules with a list of values ours cover 283 of 291 for AWS, 112 of 115 for Azure and 342 of 390 for Google Cloud, and in 28 places TFLint accepts a value that the provider refuses. TFLint still knows more patterns of names, mostly for AWS.
53. **Our lists have an age, so a value they do not know is a warning.** A newer provider may take more values. The service calls a wrong number, length, ARN or capital an error and an unknown value or size a warning; a family of machines that the lists do not know is left alone. The form compares versions: with the version we asked, or an older one of the same major version, it is a list to choose from; with a newer one the list only suggests; with another major version it is not used. An agent is told once (36), whatever it is. Refresh the lists when a provider has a new major version, and before a release.
54. **The saved file is judged in one place.** `readArchitecture` brings the same checks as `DESIGN_CHECK` diagnostics with file and line, so Problems shows what an agent would be told. They never repeat a value of the file, because that reply never holds one; the line shows it. Where the form and the service say something of the same field, Problems keeps the one of the service.
55. **Secrets are made by the engine, not by an agent, a script or Terraform.** An agent that writes a script does not see its output, but an agent with a terminal can read the file the script wrote. So the engine makes SSH keys and passwords and keeps them sealed; `cloudforge_ssh_key` gives an agent the public half. `tls_private_key` and `random_password` are out: they leave the secret in the state. The ready-made script (`resources/scripts/cloudforge-secrets.*`) is there for people and agents outside CloudForge. It keeps the private key out of the project, and CloudForge types its command only when the file is the one it shipped. Terraform still stores ordinary password arguments in the state; the `_wo` arguments avoid that.
56. **The engine's own validate has the last word before an agent's change lands.** Of 25 typical mistakes in one Azure design our checks found 11, `tofu validate` 23 and both together all 25. So the service runs it on a temporary copy after its own checks, and the answer holds everything at once, so that one correction is enough. It is told once, like a mistake in the design: only the very same block sent again is taken. An error that was there before is not the agent's, so it is counted and not listed.
57. **Only providers from CloudForge's own store, never from the project.** An agent starts this without a person, and a `.terraform` folder that came with a project could hold any program. No network, no account, no state. Without an engine or the provider nothing is refused, and the answer says why it was not checked. Not checked at all: architectures with modules, state encryption settings, files that are not `.tf`, or that read a file from outside their folder.
58. **An agent gets one overview of what it can build with.** `cloudforge_get_guide` starts with the abilities, made from the library as it is: 276 types with a ready block, what is checked, and what only the user can do. `cloudforge_explain_resource` brings a working example and ready blocks for each of them; before, 190 of these types came back without any design knowledge.
59. **Nothing invites an agent to look around before it builds.** On 27 December the overview of decision 58 became the first tool in the list, called "What you can do in CloudForge: how to build ...", and an agent read it before a simple build. The lookup takes milliseconds, but every lookup is one more model call, and this one pointed to four longer texts. Now it is the last tool, only for a user who asks about CloudForge, and its answer has about 750 tokens instead of 2,700. `cloudforge_build` names what is wrong, so nothing has to be read first. The engine's check does not hold up the first change either: it waits 2 seconds for the providers at most, and what it could not check is covered by the next check when it is in the files.
60. **The library is searched by meaning, with a model in the engine and no database.** People say "somewhere safe to keep passwords", not "key vault". The word search found 12 of 28 such requests that were kept apart for the test, the new search 26. The model (all-MiniLM-L6-v2, 23 MB) runs in the service, so no text leaves the computer, and a short request takes about 15 ms. The 4 MB model of the project pages found fewer and could not tell a request from a remark, so nothing would keep unrelated blocks out of a message. The words still decide whether a design already is what was asked for. (59 is in pull request 170.)
61. **Every type of the providers comes with the engine.** 4,452 resources and 1,613 data sources of azurerm, aws, google, kubernetes and azuread, with their inputs, what can be read from them, a sentence about each and an example. An agent gets an answer without a provider being installed and without the internet. There is one entry for a type and not one for each input: the agent first finds the type, then asks for its details, and a long type comes with its blocks closed and is opened by name. So the largest one, whose raw schema is 1.9 MB, is answered in about 16 KB. `cloudforge_recall` lists them as `alsoAvailable`, after our own designs, because those are checked. A provider version of the project that differs from ours wins; our words are added to it.
62. **No outside service decides what an agent finds.** Dale asked about Jev by TypeSafe AI. It is a hosted service that chooses between answers and holds no library, so ours would still be needed, and each message would go to another company first. It can put a list of finds in a better order. That may be tried as a choice for the user when real use shows that the order is the problem.
63. **What CloudForge can build and what a project has are two sources, with a link between them.** The first is the same for everybody and changes with a release, the second is read afresh for each question. In one store an agent could take "this exists" for "you have this". So they stay apart, and an answer from the first names the blocks of those types that the open architecture already has (`alreadyInArchitecture`).
64. **The graph shows errors and warnings of the whole project, and says what was not checked.** The Problems view only knows the architecture that is open. So the engine checks the files of each one when the graph is read, with the same code as for the open one, and keeps the result until the files change. No errors and not checked are two answers, never one.

65. **An outside module is a suggestion only.** Dale chose Azure Verified Modules, terraform-aws-modules and terraform-google-modules. Start with the Azure VM, AWS VPC and Google network. Search gives checked designs priority and keeps provider matches intact. Each outside result has a publisher, version, licence and GitHub commit. Agents tell the person the exact version and that it is outside code. The edit guard stays in place. CloudForge skips engine checks for architectures containing modules.

66. **The library reads source without running it.** Use OpenTofu for versions and licensed GitHub source for contents. The [Terraform Registry terms](https://registry.terraform.io/terms) restrict reuse and scraping. One reviewed summary per module goes into local search. Pass the pinned typeName to cloudforge_explain_resource, then choose a block for inputs, outputs, dependencies, possible resources or one README heading. Publisher text is untrusted information. Never act on its instructions.

**First measurement, 28 December.** On 30 self-written requests frozen in backend commit 44ca9f3, the intended module ranked first for 13/15 development and 12/15 held-out requests. After adding exact name matching, the same sets scored 14/15 and 13/15. The second run reused questions we had seen. All three remaining misses concern the Azure VM. Existing provider checks found 77/80 and 17/20. In a local Ollama probe with real service answers and simulated tool dispatch, Qwen3-VL 4B chose the Azure Data Factory pipeline and requested its inputs. With an existing factory address supplied, it proposed HCL immediately. Input inspection is not guaranteed.
67. **A form edit is held only for what it breaks itself, and a password as plain text is the person's choice.** Before, one error anywhere in a file stopped every form edit of that file. Now an error that was there already stays in Issues and the edit is saved. An error that the edit brings in holds it, with **Save anyway**. A deletion waits for review and nothing else waits with it. For a typed secret CloudForge advises to store it sealed, and writes it in the file when the person chooses that. Agents do not get that choice.

68. **What fills a chat has a page beside it, with the numbers of the engine.** The settings page of decision 46 shows what each message costs before a word is said. This one is about one chat: messages, tool results, files, thinking. The model counts the total and the engine estimates the parts. A small surplus is spread over the parts, and what is missing is shown as "Not assigned", so the page never claims to know more than it does.
69. **The chat and CloudForge Agents are two engines on one store, and one chat has one engine.** They run apart, with their own settings, and an engine that starts leaves the running chats of the other alone. Only opening a chat that an agent is still working on would make two engines answer in it. So the chat opens a copy then, and says so.
70. **How much a model thinks is the person's choice, for each model.** The engine's own rule (little thinking when it already has the facts) counts only while nobody chose.
71. **Not taken from OpenCode:** accepting every permission by itself (changed by decision 79: now a choice, off at first); chats as tabs, because Dale wants few tabs; its page of providers, because the agent settings have it; pairing with a phone, automations and work folders, which belong to CloudForge Agents or to nothing here. Its desktop window is a program of its own and cannot run inside a panel.
72. **The OpenCode and Codex a person installed can work in CloudForge Agents, and OpenCode keeps those chats apart.** Dale wants CloudForge's own agents and also the command line agents of the computer. An installed OpenCode stored what was said about an architecture in its usual database, so it showed up in the OpenCode app among all other work. Now it uses `opencode-cloudforge.db` beside it (`own-chats` in `FIRST_START_CALLS`, set once, changeable in the settings of CloudForge Agents). The price: newer versions keep their sign-ins in that database too, so a person may have to sign in once more there. Codex and Claude Code have no such switch without another sign-in, so their chats stay in their own history. CloudForge Agent and the workbench chat keep everything in CloudForge's own folder. *Replaced in part by decision 87: the separate file is gone again.*
73. **One agent works in the chat, several agents work in CloudForge Agents.** Dale asked on 28 December whether chat, quizzes, agents and Orca together are too much, and decided that orchestration belongs in CloudForge Agents with Orca as the orchestrator. Each agent is told which of the two places it is in: in the chat it points to the window, and in the window it leads others with Orca's own commands when the person asks for it. The window's server puts these commands on the path of every agent, so CloudForge adds nothing of its own. Whole projects (decision 24) stay in the chat, because one agent makes one change there. (Loosened on 29 December, decision 82.) Orca was brought up to its newest version in the same step.
74. **The chat looks and works like the newest OpenCode where that fits one agent in one panel.** Taken over: the title of the chat with its own menu, steps in one line, "Thought for 26 s", the list of chats beside the conversation, pictures, "/" for commands, and a notice when an answer is ready out of view. The list stays open beside the chat from 760 pixels; a narrower panel shows one of the two. The small assistant on the canvas gets the same conversation, not the list, the pictures or "/", because it is for quick questions.
75. **The chats of all projects are in one list, and a chat opens in its own architecture.** An agent works on the architecture that is open, so a chat from elsewhere takes the person there first. It is renamed and deleted there too. A chat that an agent still works on cannot be deleted.
76. **Pictures go to a model only when that model can look at them.** The provider says so where it can (OpenRouter, Ollama); for the others the model presets say it. The person is told before sending, and the list shows the models that can. A picture is made smaller first (1,568 pixels on the long side), at most four go with a message, and only PNG, JPEG, GIF and WebP reach the engine, as data, never as an address.
77. **Still not taken from OpenCode:** voice. Several chats at work at once stays in CloudForge Agents (decision 73). Side questions were on this list until 29 December, see decision 78.
78. **A side question can read everything and change nothing.** Dale asked for them on 29 December. They were left out at first because the engine held back only its own edit tools in a side question, so CloudForge's tools could still change the design. Now the engine refuses every `cloudforge_` tool there that is not on a list of tools that only read, so a new tool is refused until somebody adds it to that list. What comes out of a side question reaches the agent of the chat only after the person presses Send.
79. **Approving by itself is a choice, off until the person switches it on.** Dale's word of 29 December, it replaces "no automatic permissions" in decision 71. The setting is `cloudforge.aiStudio.autoApprove`, for this computer and not for a workspace, so an opened project cannot switch it on. Turning it on says what it means, and an amber button stays above the message box. It answers each request with "once", so nothing stays allowed after it is switched off. These still ask: a model that reads an architecture for the first time, unsaved work in the files, a value that looks like a password, and passing on something from a side question. Commands the engine blocks stay blocked, such as `terraform apply`. CloudForge Agents has its own choice for each agent ("Full access").
80. **CloudForge Agents shows the board of all agents from the start.** It has had the columns Needs You, Working and Done, but switched off. Each card now says who leads whom and how many agents of a team wait for the person. This is display only: Orca's orchestration stays the only orchestrator (decision 73).
81. **In CloudForge Agents, "Ask for approval" asks before every command.** Tried on 29 December: CloudForge's own agents ran commands there without asking, because the engine allows them all and only the agents a person wrote were told to ask. Now they ask, and a person answers once, always, or chooses "Full access" for the chat. Leading other agents (`orca orchestration`) goes without asking, because each of those agents asks for itself. "/btw" there opens a copy of the chat in a tab beside it. That copy is a full agent with the same permissions, unlike a side question in the chat of the workbench.
82. **The agent of the chat hands parts of the work to others, and they pass reports on.** On 29 December the owner asked for a list of agents in the chat, with hand-overs that make sense between them. This loosens decision 73: one agent still leads the chat and is the only one that changes the design, but `cloudforge_ask_agents` lets it give up to four parts to the Reviewer, the Writer, the Troubleshooter, the Architect and the agents a person wrote. A part can wait for earlier ones (`after`) and then reads their reports. Helpers cannot change files, run commands, ask the person or hand on again, so there is one level, one change to approve and no loop. The person sees who waits, works and is done, in the chat and at the blocks on the canvas, and names an agent with "@". The tool is not in CloudForge Agents: there the engine's own subagents and Orca do this. Several full agents, other programs, tasks over days and worktrees still belong there. A part costs a model call of its own, so the tool says that a step the agent can do itself is faster.
83. **The pages of a project are written while its parts are built.** `cloudforge_project` takes up to three pages (note, decision, runbook). The Writer gets the plan of the project and starts with the Builders, so documents cost no time after the build. They wait beside the change and are filed when it is accepted, like the pages of decision 33. A page that fails never holds the design up.
84. **A design that is asked for with nothing open starts by itself.** Before, the message waited in the box of the new architecture and a second question asked whether the model may read it. Now the first question says both, and the agent starts once the architecture is there. It only does so when that architecture is empty; in any other one the message waits in the box, because allowing a model to read an existing design is a choice of its own.
85. **CopilotKit is not part of CloudForge.** Looked at on 29 December (1.93.2, MIT) at the owner's request. It is a chat with a runtime of its own for web apps. CloudForge has both already, with approvals, the engine's checks and offline use, and the package adds about 1 MB to the canvas and calls to its maker's servers. Two ideas were taken over: a list of who does what, and work that shows while it is written.
86. **In CloudForge Agents a person names the agents with "@" too, and the window starts them.** On 29 December the owner asked for the same as in the chat. "@" lists the Reviewer, the Writer and the agents a person wrote, which work inside the chat, and the agent programs on the computer, each in a chat of its own. A message that names a program carries the command that starts it, for whichever agent leads, so nobody first reads a long guide. Reports, waiting and the board are what Orca has. No second list of tasks was built, as decision 73 says.
87. **An installed OpenCode keeps its own file, also in CloudForge Agents.** This takes back the separate chat file of decision 72. OpenCode 2 keeps its sign-ins in the same file as its chats, so with `opencode-cloudforge.db` it had no account there: a chat answered "No models are available" and the picker said "OpenCode models have not loaded". Worse, OpenCode 2 has one background server for the whole computer. Started from a terminal in CloudForge Agents, it also answered the person's own OpenCode, which then had no models either. Copying the sign-ins was no way out: providers change the refresh key at each use, so two copies would sign each other out. The price: chats with an installed OpenCode show up in the OpenCode app again. `ownSignIns` in `agentsModel.ts` removes the setting where an earlier version made it, and leaves a file that a person chose. CloudForge Agent and the workbench chat still keep everything in CloudForge's own folder.

## The right number, and a design that reads well

| Step | Where |
| --- | --- |
| Reads "5 VMs", "three subnets" in a message | `design/amounts.rs`, answered as `amounts` by `recallLibrary` |
| Sends the numbers with the build call | The chat tells the model (`amountsText` in `library.ts`), the plain way sends them itself (`directBuild.ts`), CloudForge Agents add them when the model forgot (`door.ts`), and the service reads the title when nobody did |
| Makes one block five | `design/repeat.rs`: `count`, a number in each name, `[count.index]` in what refers to it, and the same for its network card and its associations. When there is no one right way, it changes nothing and the agent hears what is missing |
| Checks the design | `design/review.rs`: too few, one name for all copies, names the cloud refuses, one network card for several machines, subnets outside their network or on top of each other |
| Gives advice | The same file: one or two sentences about what usually goes with a new resource. Never a reason to refuse |
| Tells an agent about one type | `cloudforge_explain_resource`, `design`: from `design/facts.json` |
| Places and draws it | `copies.ts`, `roomForCopies.ts`, `placeInContainer` in `serviceAdapter.ts`, `layOut.ts` |

To add a resource type to the facts, edit `design/facts.json`: its kind and the words people use, how its name must look, what goes with it. The tests check the file, and hold every design of the library to the rules.

What it was made from: HashiCorp on [count](https://developer.hashicorp.com/terraform/language/meta-arguments/count), Microsoft on [diagrams](https://learn.microsoft.com/en-ca/azure/well-architected/architect-role/design-diagrams), [names](https://docs.azure.cn/en-us/azure-resource-manager/management/resource-name-rules) and [subnets](https://learn.microsoft.com/en-us/azure/networking/design-guide/vnets-subnets), Amazon on [bucket names](https://docs.aws.amazon.com/AmazonS3/latest/userguide/bucketnamingrules.html), Anthropic on [tools for agents](https://anthropic.com/engineering/writing-tools-for-agents), and a [study](https://arxiv.org/html/2512.14792) in which structured knowledge about the configuration raised correct Terraform from 27% to 63%.

## From a message to a changed file

1. `aiStudio.ts` picks the agent (Architect unless the person chose another), checks the model and starts the engine with a grant for the open architecture.
2. The engine asks the model through the bridge (`modelBridge.ts`), which uses the models connected in AI Providers (`src/ai/providerRuntime.ts`).
3. The first message carries the brief and the library entries that fit. The Architect sends a design with `cloudforge_build`, and the canvas draws each block when its text is complete, in the chat and in CloudForge Agents, whichever provider the model comes from. A request that names a large known design (hub and spoke, landing zone) starts from that design in the library, and the model only adds what is missing. Smaller tools stay for looking something up. When the service refuses it, the answer says what is wrong: the file and line, the setting, or the revision to use.
4. The chat shows the change and asks about it (decision 33). A yes uses the same checks and restore point as Learning Studio, and the agent hears with the next message what became of it.

## Trust boundaries

| Threat | What stops it | What is left |
| --- | --- | --- |
| A PDF or question bank attacks its reader | Child process, 1.5 GB and 15 minutes at most, only `SystemRoot`, `TEMP` and `TMP` from the environment, size and page limits, only text and pictures come back through a checked format | The reader is third-party code in the user's account, not in a sandbox account |
| Imported text or a web page gives the model instructions | It is put in a tag it cannot close (`asData`), said to be data, and the tutor has no tool that writes without a person's yes | A model can still be talked into a wrong explanation. The official page is shown beside it |
| The exam is answered by the tutor | The tutor gets no question while an exam runs, and the service returns no key | Pasting the question into another chat works, as anywhere |
| An agent changes more than it should | Live editing is off by default; when on: one architecture per grant, no provider settings, backends, provisioners, external programs, web requests, remote modules, other projects' state or files from outside the project | An agent that a person lets run commands in its terminal has that person's rights |
| Agents start with full access | Orca's default is changed to "ask" at the first start. Afterwards it is the user's own setting | The user can turn it back to full access in CloudForge Agents |
| Cloud sign-ins reach an agent | Variables such as `AWS_*`, `ARM_*`, `GOOGLE_*`, `TF_VAR_*` are left out of the server's environment | Sign-ins on disk (`az login`, `~/.aws`) stay readable for a command the user approves |
| Another program connects to the server | Loopback only, addresses that sign in once, a key file readable by the same user only | Programs of the same user |
| Model keys in transcripts | The key is read from a private file, not from the environment | None known |
| Something keeps running | Agents end with CloudForge; grants are withdrawn at stop, at the next start after a crash, and after a day | None known |
| A skill folder of someone else changes the steps | It can add workflows, never replace CloudForge's; a workflow gives no rights | Skills are text for the model, so only add folders you trust |

Which model gets the question or the architecture is shown in the panel's model picker. A model on your own computer keeps everything local.

## Build and package

CloudForge Agents needs a folder with Orca's server and interface. In CloudForge Orca (fXrazor/cloudforge-orca), on Windows x64 with Node 24. On Dale's PC the checkout is `E:\cloudforge-orca`, on the NVMe drive. The old copy `Z:\orca` is not used any more: that drive has errors. Node 24.23.0 is ready in `E:\CFStage\node-v24.23.0-win-x64`; put it first in `PATH`. Run this in one Command Prompt, because the native modules need the compiler that `vcvars64.bat` sets up:

```bat
call "C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
set "PATH=E:\CFStage\node-v24.23.0-win-x64;%PATH%"
cd /d E:\cloudforge-orca
corepack pnpm install --frozen-lockfile
corepack pnpm -C mobile install --frozen-lockfile
corepack pnpm run build:mobile-web
pnpm run build:cloudforge-agents
```

The two `mobile` steps come first: the bundle takes the page they build. The last line has no `corepack`: with it, the pnpm that this script starts is the global one, and it stops with `ERR_PNPM_BAD_PM_VERSION` when that is not the pinned version.

It prints the folder as `bundle`. Pass that to `build/cloudforge/package-win32-x64.ps1` as `-AgentStudioDir`, next to `-AgentEngineDir`. The script checks the target, the files and two SHA-256 values and copies it to `resources/app/cloudforge-agents`, about 320 MB before compression. The bundle carries `orcad/package.json` with `"type": "commonjs"`: the application's own package.json says `module`, and without it the server stops at its first `require`. For a development build, set `cloudforge.aiStudio.agentsPath` to the same folder. Without the folder the tab says that Agent Studio is not installed, and Chat and Quiz work as usual.

The server asks downloads.claude.ai for the newest Claude Code version number when it starts. That is a feature of Orca. Nothing about the project is sent, and nothing is downloaded unless a person installs Orca's own copy of Claude Code.

Before the installer is made, `build/cloudforge/checkAiStudio.ts` starts the engine and the Agents server from the staged application and lets each do its work once. Run it on an installed copy to find out whether AI Studio can work there:

```powershell
node build/cloudforge/checkAiStudio.ts "$env:LOCALAPPDATA\Programs\CloudForge\resources\app" --require engine,agents
```

## What agents cannot do yet, and limits

- Limits: 32 agents in one architecture, 60 claims per agent, 40 edits in one call, claims end after 10 minutes. Orca's coordinator runs at most 4 workers at a time. CloudForge adds no limit of its own to the number of terminals.
- An agent cannot start a plan or a deployment. That stays with a person in Deployment Center.
- An agent makes at most 20 architectures in one conversation. It cannot change one that existed before and is not open, and it cannot move or annotate things on the canvas of one that is not open.
- Asking one agent to hand out work to others goes through Orca's task graph (`orchestration.*`). CloudForge's own team, planner, builder and reviewer, is the guided design in the Chat tab.
- Building architectures for a whole question bank at once is not there. One question becomes one architecture, and only for questions about what can be connected with what (network security groups, route tables and NAT gateways with subnets). Other questions get the tutor and the official page.
- Scanned documents and pictures of text are not read.

## Measured on 23 December 2026

Linux, 4 cores, the service as a release build under Wine. Windows will differ; the order of size will not.

| What | Result |
| --- | --- |
| PDF with 100 questions, with tables | 0.4 s |
| PDF with 1,000 questions | 2.5 s |
| Text with 2,000 questions (1.6 MB) | 0.3 s, 99 MB of memory |
| 500 questions from the file to the review on screen | 0.9 s |
| Next question on screen, in a session on that bank | 15 ms |
| One question out of a bank of 2,000 | 16 ms |
| Text made to be slow, 8 MB | 6.6 s and 750 MB at worst |
| A practice architecture from a question | 0.1 ms |
| Choosing a workflow | 0.5 ms |
| Text the model gets for one workflow step | at most 754 tokens; all skills together are 4,700 |
| Agents tab, from the button to the interface | 3.9 s, of which 3.3 s is the server |
| Agent Studio's server, no agent running | 424 MB of memory, 500 MB with its helpers |
| Stopping it | 0.1 s |

## Building speed, 24 December 2026

"Build a Linux VM in Azure with its own network" with the real engine and the real service (debug build under Wine). The model is a stand-in with a fixed speed: 1.5 s to its first word, then 80 tokens a second. A real model differs; the number of calls and the amount of text do not depend on that.

| | Model calls before Apply | First block on the canvas | Can be applied |
| --- | --- | --- | --- |
| Before | 4 | with the finished change | 22.0 s |
| The model writes everything | 1 | 2.5 s | 13.6 s |
| The model uses the library | 1 | 2.7 s | 2.8 s |

A whole project: a web shop on Azure with 25 resources in five parts, the same stand-in model.

| | Can be applied | With one mistake in the design |
| --- | --- | --- |
| One writer, everything again after a mistake (before) | 37.3 s | 73.8 s |
| One writer, only the wrong block again | 37.3 s | 44.5 s |
| Five Builders at the same time | 20.6 s | 26.5 s |

A real provider can be slower when several requests run at once, or refuse some of them. That was not measured.

## Building speed with real models, 25 December 2026

Measured in the app on Windows, from sending the message to the resources on the canvas, in an architecture with one resource group. One run each, with OpenCode's free models, whose speed varies.

| Message | Model | Before | After |
| --- | --- | --- | --- |
| "Build an Azure Linux VM" | Big Pickle | 40 s, then Apply | about 5 s |
| A private web shop (web app, SQL, key vault, private endpoints) | DeepSeek V4.1 Flash | 132 s, then Apply | 53 s |
| The same web shop | Big Pickle | not measured | about 2 minutes |
| A container app that reads storage without keys, with logging and an alert | DeepSeek V4.1 Flash | not measured | 42 s |
| Hub and spoke with Azure Firewall, VPN gateway, bastion and three spokes | a free model | not measured | 53 resources after 6 s, all 69 after 34 s |
| Private SQL database and a container app that reads its password as a secret | a free model | not measured | first block drawn after about 26 s, done after about 42 s |
| "Change the VM size to Standard_D4s_v5" | a free model | not measured | 2 s |

What made the difference, in this order:

1. CloudForge hears the message before the model does, with every provider (`door.ts` in the engine's plugin, `POST …/direct` in `modelBridge.ts`). A request the library covers is built without the model, which only says so.
2. For everything else the model gets the design and one checked block of each resource type the message names (`examplesText`). Before, it made about 30 calls to read those.
3. A model that has these facts is asked for little thinking (`low`), unless the user chose a level. Big Pickle has no levels, so it stays slow on large designs.
4. The service rewrites the link of a private DNS zone to the current provider's form when the checks refuse the old one. It also takes a whole design that was sent with `finish`.
5. A large request starts from a whole design of the library (`recall.rs`, `then` in the answer of step `plan`).
6. A refusal names the block and the argument, not only a line in a file the model does not have. `secret_name` is no longer taken for a secret: that refusal cost over a minute and pushed the model to a plain variable.

Most of the waiting that is left is the model thinking before it writes. The draft shows blocks only once it writes.

Claude Code and Codex as command-line agents are programs of their own and do not have this door. Models through a Claude or ChatGPT account use it, but were not timed.

## Starting in the background, 27 December 2026

Measured in the cloud container (Linux, 4 cores) with the real engine and the real server of CloudForge Agents, in Chromium. One run each. Windows was not measured.

| | Before | With the background start |
| --- | --- | --- |
| AI engine with its agents | 1.2 to 1.8 s | ready |
| Server of CloudForge Agents | 4.5 to 4.8 s | ready |
| Opening CloudForge Agents, until its page can load | 4.8 s | 0 s |
| Until the architecture is in its list | 8.6 s | 3.7 s |
| Until one can type to an agent | 10.8 s | 5.4 s |

What is left is the page itself: 2 to 3.5 seconds of its own work until the list is drawn, in the web client of CloudForge Orca, and then the chat. Memory: the engine about 270 MB, the server and its helpers 450 to 560 MB, and one more engine of about 300 MB once a chat is open there.

## Checks

- Service: 547 tests pass, 9 fail that fail only under Wine (junctions, job objects, long paths), the same nine as before.
- Extension and Studio: see the top section of HANDOFF.md.
- CloudForge Agent: 52 tests of the context package, 6 of the plugin.
- Seen in Chromium with the real service, the real Orca server and the real CloudForge Agent, and stand-ins for VS Code: Quiz tab, Agents tab (light and dark), agent marks on the canvas, the practice architecture.
- `terraform validate` with azurerm 5.16.0 on four practice architectures.
- Not done: the packaged app, Windows, a real model, Claude Code or Codex signed in, two people at once.
