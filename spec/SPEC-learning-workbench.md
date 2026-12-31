# Spec: Dedicated Learning Activity Bar & Workbench Dashboard (`learning-workbench`) — V1

## Objective

Give Learning Studio its own first-class **Learning** Activity Bar container and full-screen **Learning Dashboard** editor tab inside VS Code's Workbench — completely separated from **AI Studio / Agents** — while moving and refactoring the proven question-bank, PDF import review, practice/exam session, and progress UI out of `aiStudio/`.

Per Dale's direction:
- Remove the `Quiz` tab from AI Studio (`cloudforge.aiStudio`) so Workbench Chat stays 100% focused on building architectures.
- Remove pointless old built-in quiz banks (`oldBanks` / bundled quiz stubs) and the hardcoded 3-rule `studyLab` stub.
- Keep **"Generate questions from my own uploaded PDF/notes"** alongside importing PDFs/Markdown/CSV/JSON, pasting questions, running practice/exam sessions, searching your question database, and launching interactive canvas scenarios.

**Users:** Cloud learners and certification candidates studying inside CloudForge without cluttering their AI coding/architecture chat panel.

## Tech Stack

- **Workbench Integration:** VS Code Extension API (`viewsContainers.activitybar`, Sidebar `WebviewViewProvider` for quick navigation/actions, full-width `WebviewPanel` editor tab for the Learning Dashboard & active study/exam sessions).
- **UI & Styling:** Pure TypeScript HTML/CSS renderer (strict nonce CSP, zero unsafe `innerHTML`, WCAG 2.2 AA contrast & keyboard navigation, respecting dark/light themes and CloudForge violet `#8B5CF6` accent).
- **Icons (per `AGENTS.md` & `test/editorTabIcons.test.ts`):**
  - Activity Bar icon: `extensions/cloudforge/resources/learning/learning-mark.svg` — square cropped `viewBox`, uncolored monochrome mask so VS Code renders it white in dark themes and black in light themes.
  - Editor tab icon: `extensions/cloudforge/resources/learning/learning-mark-purple.svg` — square cropped `viewBox`, painted `#8B5CF6` (never `currentColor`), checked automatically by `test/editorTabIcons.test.ts`.

## Commands

Run from `E:\Orca\CloudForge-Code\wrasse`:

```powershell
# TypeScript check
.\node_modules\.bin\tsc.cmd -p extensions\cloudforge\tsconfig.json --noEmit

# Build extension bundle
Set-Location extensions\cloudforge; node esbuild.mts

# Unit tests (including icon standard & plain-word checks)
Set-Location extensions\cloudforge
node --experimental-strip-types --test test\editorTabIcons.test.ts test\study.test.ts test\studyFlow.test.ts test\aiStudio.test.ts test\learningWorkbench.test.ts
```

## Project Structure

```text
extensions/cloudforge/
  package.json                     → Add `cloudforge-learning` Activity Bar container, `cloudforge.learning.sidebar` view, commands (`cloudforge.learning.open`, `cloudforge.learning.importPdf`, `cloudforge.learning.pasteQuestion`, `cloudforge.learning.openScenario`); update `package.nls.json`
  resources/learning/
    learning-mark.svg              → NEW: Square cropped monochrome graduation/book mark for Activity Bar
    learning-mark-purple.svg       → NEW: Square cropped `#8B5CF6` copy for Learning Dashboard editor tab
  src/learningWorkbench/
    learningWorkbench.ts           → NEW: Host controller owning the Sidebar WebviewView + full-screen Learning Dashboard WebviewPanel (replaces Quiz tab wiring in `aiStudio.ts`)
    learningFlow.ts                → Refactored & moved from `src/aiStudio/studyFlow.ts` (removes `oldBanks`, removes hardcoded 3-rule `labConcept` gate, adds `searchQuestions`, PDF Tier 3 Vision rescue trigger, and universal "Build Scenario" action)
    learningDashboardView.ts       → NEW / refactored from `studyView.ts` + `studyPage.ts`: full-screen Workbench Dashboard with clean 4-section layout (Search & Quick Actions, Your Question Banks, Practice/Exam Sessions & Weak Domains, Saved Scenarios)
    learningQuestionView.ts        → Refactored & moved from `src/aiStudio/studyQuestionView.ts`: question view with exhibit image viewer, interactive "Build Scenario on Canvas" button on EVERY cloud question, "Ask Learning Tutor" isolated side drawer, and Reveal/Check controls
    learningSidebarView.ts         → NEW: Compact Activity Bar sidebar (quick bank switcher, recent sessions, saved scenarios list, "Import PDF…", "Paste Question…", "Open Learning Dashboard")
  src/aiStudio/
    aiStudio.ts                    → Remove Quiz tab (`studyFlow`, `studyView`, `studyPage`, `studyLab`), keeping `cloudforge.aiStudio` purely Chat! Keep a thin redirect if a user pastes an exam question in Chat offering one-click **"Open in Learning Studio"**
    aiStudioView.ts                → Remove `Chat | Quiz` tab switcher bar (reclaiming vertical space per CloudForge's canvas-first design rule!)
  src/learning/
    studyLab.ts                    → DELETED (replaced by `scenario-builder` module)
  test/
    learningWorkbench.test.ts      → NEW: Tests dashboard state, search filtering, PDF rescue UX, absence of old built-in quizzes, and AI Studio Quiz-tab removal
    editorTabIcons.test.ts         → Add `resources/learning/learning-mark.svg` and `learning-mark-purple.svg` assertions
```

## Code Style & Interface Contracts

### `package.json` Activity Bar Contribution

```json
{
  "id": "cloudforge-learning",
  "title": "%viewContainer.learning%",
  "icon": "resources/learning/learning-mark.svg"
}
```

### Dashboard Screen Architecture (Full-Screen Workbench Tab)
1. **Top Command Bar:** Search box (live FTS5 + vector search across all imported banks via `study.searchQuestions`), **Import PDF / Notes…**, **Paste Question(s)**, and **Filter chips** (All / Weak / Bookmarked / Has Scenario).
2. **Your Question Banks:** Cards showing bank name, certification tag, question count, mastery meter, quick actions (**Practice**, **Exam**, **Generate more from attached PDF/notes**, **Browse**, **Delete**). Zero built-in/placeholder banks.
3. **Import Review Screen:** Shows extracted questions, tables, exhibit image thumbnails, OCR/low-confidence badges, one-click **"Enhance exhibits & fix flagged with AI"** (Tier 3 Vision rescue), inline edit/skip, and **"Generate questions from these notes"** when importing study notes rather than a pre-made bank.
4. **Active Question & Practice Screen (2-column wide layout):**
   - Left: Question body, structured tables, clickable exhibit viewer, answer options, Reveal / Check with official docs.
   - Right (contextual, collapsible): **Interactive Scenario** card (**"Build Interactive Scenario on Canvas"** / **"Open Linked Scenario"**) + isolated Learning Tutor Q&A scoped strictly to this question (never pulls in unrelated workspace files or Terraform build chat history).

## Testing Strategy

- **Unit tests (`test/learningWorkbench.test.ts`, `test/studyFlow.test.ts`):**
  - Verify `learningFlow` calls `searchQuestions`, supports bank import/review/rescue, keeps "Generate questions from uploaded PDF/notes", and has zero references to built-in/old quiz banks or `labConcept`.
  - Verify HTML rendering escapes all untrusted PDF/model text and enforces nonce CSP.
- **Icon & Workbench tests (`test/editorTabIcons.test.ts`):**
  - Verify `learning-mark.svg` has a square cropped `viewBox` and `learning-mark-purple.svg` uses `fill="#8B5CF6"` without `currentColor`.
- **AI Studio regression tests (`test/aiStudio.test.ts`):**
  - Verify AI Studio renders cleanly without the `Quiz` tab and all Chat / Agents / Model Picker flows remain unbroken.

## Boundaries

- **Always:**
  - Follow CloudForge's canvas-first and icon standards (`#8B5CF6` tab icon, monochrome activity bar icon, square cropped `viewBox`).
  - Keep Learning Studio's webview state and tutor conversations 100% isolated from AI Studio's architecture chat.
  - Dispose all webview message listeners cleanly inside `panel.onDidDispose`.
- **Ask first:**
  - Removing any public command ID that external keybindings or docs reference without keeping a compatibility redirect to `cloudforge.learning.open`.
- **Never:**
  - Leave duplicate Quiz UI inside `cloudforge.aiStudio` once moved to `cloudforge-learning`.
  - Re-introduce hardcoded/built-in quiz banks or touch the Template Library's architecture templates.
  - Render prices inside Learning Studio questions or scenarios.

## Success Criteria

1. Clicking the new **Learning** icon in the Activity Bar opens the Learning sidebar and full-screen **Learning Dashboard** editor tab (with violet `#8B5CF6` tab mark).
2. AI Studio (`cloudforge.aiStudio`) no longer shows a `Quiz` tab or `Chat | Quiz` tab bar; all Chat/Agents functionality passes existing tests.
3. No built-in/old quiz banks or hardcoded 3-rule `studyLab` stubs remain anywhere in Learning Studio; **"Generate questions from my own uploaded PDF/notes"** works cleanly.
4. Learners can search across all imported questions by keyword or concept (powered by `learning-db`), review/rescue PDF imports, run practice/exam sessions, and click **"Build Interactive Scenario"** on *any* question.
5. `editorTabIcons.test.ts`, `learningWorkbench.test.ts`, `aiStudio.test.ts`, and `tsc --noEmit` all pass with 0 errors.

## Out of Scope (Deferred)

- **V2:** Multiplayer / shared classroom question banks.
- **V2:** Custom theming or drag-reordering of dashboard widgets.

## Open Questions

None — ready for approval.
