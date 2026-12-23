# Project documents and work

Every project can hold its own documentation and track its own work. Each page is a Markdown file inside the project, so Git, search and any other editor can read it too.

## Where to find it

- **Documents** in the CloudForge side panel lists every Markdown file of the project, by type or by folder.
- Click a page to open it as a tab. **Open as text** shows the Markdown.
- **Open Work Board** opens the tab with all pages: Board, Table, Timeline, Calendar, To-dos and Graph.

New pages go to the `docs` folder. The setting `cloudforge.documents.folder` changes that.

## Page types

| Type | For | Folder |
| --- | --- | --- |
| Work item | One job, with a status, priority, owner and dates | `docs/work` |
| Runbook | Steps to follow when something happens | `docs/runbooks` |
| Decision | What was decided and why | `docs/decisions` |
| Incident | What went wrong and when | `docs/incidents` |
| Meeting | Notes and actions | `docs/meetings` |
| Daily note | A page for each day | `docs/daily` |
| Concept, API, SLO, Policy, Note | Everything else | their own folders |

Each type starts with its own headings and properties. **Change Page Templates** lets a project use its own.

## Writing

- Type `/` for blocks such as tables, to-dos, code and callouts.
- Type `[[` to link to another page, or to make a new one. Type `@` to link to a page or a resource of the open architecture.
- Paste or drop a picture. It is kept in `docs/assets`.
- The panel on the right shows which pages link here, where this page links to, the outline, and a graph.
- Renaming a page renames the file, and links to it follow.

Pages save shortly after you stop typing. Turn that off with `cloudforge.documents.autoSave`. If a file changes outside CloudForge, the open page shows the new text.

## From the canvas

A page written on the canvas can become a file: open it and choose **Keep in the project documents**. Links to resources stay links. A page with the same name is never replaced without asking.

## Tracking work

A work item has a status: Backlog, To do, In progress, Done or Cancelled.

- **Board**: drag a card to another column to change its status. Group by status, priority, owner or cycle.
- **Table**: change properties of many pages in one place.
- **Timeline** and **Calendar**: drag a bar or a page to change its dates.
- **To-dos**: every open checkbox of every page. Ticking one here ticks it on its page.
- **Part of** puts a work item under a bigger one, which then shows how much of it is done.
- **Blocked by** marks work that waits for other work.

**Give to AI Studio** on a page writes a message about it in AI Studio. You read it and send it. Agents know these pages and keep the status and the steps of a work item up to date.

Search by word, or by property such as `status:done` or `owner:sam`.

## Sending a page

**Send this page encrypted** makes one file that opens in a web browser with a password. Send the password another way than the file. Nothing is uploaded, and a lost password cannot be recovered.

## The files

```markdown
---
type: work
status: In progress
priority: High
due: 2027-01-10
part of: "[[Move the shop]]"
---

## What is needed
```

The part between the `---` lines holds the properties. Obsidian and other Markdown tools use the same form.
