# Project documents and work

Every project can hold its own documentation and track its own work. Each page is a Markdown file inside the project, so Git, search and any other editor can read it too.

## Where to find it

- **Documents** in the CloudForge side panel lists every Markdown file of the project. The `…` menu of the list groups them by type, by folder or by tag.
- Click a page to open it as a tab. **Open as text** shows the Markdown.
- **Open Work Board** opens the tab with all pages: Board, Table, Timeline, Calendar, To-dos, Zettelkasten and Graph.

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
| Fleeting, literature, permanent and index note | The [Zettelkasten](#zettelkasten) | `docs/notes/…` |
| Concept, API, SLO, Policy, Note | Everything else | their own folders |

Each type starts with its own headings and properties. **Change Page Templates** lets a project use its own.

## Folders

Group the **Documents** list by folder to see the folders of the project as they are on disk, including empty ones.

- **New Folder…** in the menu of the list, or on a folder, makes one. Write `platform/network` to make a folder inside another.
- Drag a page or a folder onto another folder to move it, or use **Move to Folder…**.
- The folder name at the top of an open page moves that page.
- Renaming or moving a folder keeps every link to its pages working, Markdown links included. An open page stays open.
- Deleting a folder asks first and puts it in the recycle bin.

## Reading a long page

A page with two headings or more has a **table of contents**. You don't write or update it: it is made from the headings while you type, and nothing is added to the file. Beside the text on a wide page, above it on a narrow one. Click a heading to go there. The part you are reading is marked. Click the title of the contents to fold it.

Properties without a value are folded behind a line such as **3 empty**, so the text starts higher on the page.

## Writing

- Type `/` for blocks such as tables, to-dos, code and callouts.
- Type `[[` to link to another page, or to make a new one. Type `@` to link to a page or a resource of the open architecture.
- Paste or drop a picture. It is kept in `docs/assets`.
- Link to one part of a page with its heading: `[[Restore the database#Roll back]]`.
- Point at a link for a moment to read the page behind it without leaving yours.
- Renaming a page renames the file, and links to it follow.

Pages save shortly after you stop typing. Turn that off with `cloudforge.documents.autoSave`. If a file changes outside CloudForge, the open page shows the new text.

## The panes beside a page

Three panes follow the page in front:

- **Links**: the pages that link here, each with the sentence around the link, and the pages, resources and unwritten pages this one links to. **Named without a link** lists pages that mention this page by name. Press the link button on a sentence to turn the name into a link.
- **Outline**: the headings of the page. Click one to go there. The heading you are reading is marked.
- **Graph**: the pages around this one.

They open on the right with the first page of a project. The three buttons at the top right of a page show and hide them.

Arrange them as you like:

- Drag the border between two panes, or the edge of the side, to resize them.
- Drag a pane by its title to another place, to the left side or to the bottom. **Move This Pane…** in its `…` menu does the same without dragging.
- Click a title to fold a pane.
- **CloudForge: Put the Page Panes Back** in the Command Palette puts all three back on the right.

The arrangement is still there when you open CloudForge again. To keep several arrangements, for example one for writing and one for diagrams, first turn on the setting `workbench.namedLayouts.enabled`, which is still experimental. **New Layout...** and **Switch Layout...** in the Command Palette then save an arrangement and switch between them.

### Graph settings

The first button on the graph opens its settings:

- **Show**: how many steps from the open page, links to it and from it, a search, tags, resources, unwritten pages and pages without links. The pane can also show the whole project.
- **Look**: colours by type, folder, tag or status, arrows, and the size of names, dots and lines.
- **Spacing**: how far apart the dots sit.

Click a dot to open its page. **Open Page Graph** shows the whole project in a tab, with its own settings.

## Zettelkasten

A Zettelkasten, German for a box of slips, is a way to keep what you learn: one idea in each note, in your own words, linked to the notes it belongs with. Open it with **Open Zettelkasten** in the menu of the Documents list, or as a tab beside the board.

| Note | For |
| --- | --- |
| Fleeting note | A quick thought, to look at again soon |
| Literature note | What a book, article or talk says, with its source |
| Permanent note | One idea, written so that you still understand it next year |
| Index note | A starting point that links to the notes about one subject |

The way it works:

1. Type a thought in **Write down a thought** and press Enter. It waits under Fleeting notes.
2. Later, choose **Make it permanent** on the ones worth keeping, and delete the rest. A literature note has **Write a permanent note from this**, which keeps the source.
3. When a note leads to another idea, choose **Continue this note**.

Permanent notes get a number by themselves. A note that continues 1 becomes 1a, the next one 1b, and a note that continues 1a becomes 1a1. The number shows where an idea came from, and the list shows the notes in that order. The number stays the same when you rename or move the note.

**Not linked yet** lists permanent notes without a link to or from another page.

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
