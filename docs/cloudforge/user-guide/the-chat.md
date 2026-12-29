# The chat

One agent leads the chat and works with you on the open architecture. It can give parts of the work to other agents. It shows every change before it is made, unless you let it approve by itself.

## Your message

- **Enter** sends. While the agent works, your message waits for the end of the answer. **Ctrl+Enter** or **Send now** gives it to the agent at once. To make that the usual way, set **Follow Ups** in the settings of CloudForge's AI Studio to `now`.
- **+** adds a picture, a page or a resource. You can also paste a picture or drop it on the box. Four pictures fit in one message.
- **@** names an agent, a page or a resource. **/** shows the commands, for example `/rename`, `/copy`, `/review`.
- Not every model can look at pictures. The box says so, and **Choose another model** shows the ones that can.

## The answer

- One line sums up the steps the agent took. Click it to see each step.
- **Thought for 26 s** opens what the model was thinking, when it tells.
- The button under an answer copies it.
- When an answer is ready, or the agent needs you, and the chat is not in view, CloudForge tells you. The setting **Notify** switches that off.

## Agents that take a part

Click the name of the agent in the message box to see all agents. The first group can lead the chat. The second group takes a part of the work:

| Agent | What it does |
| --- | --- |
| Reviewer | Checks the design for security, reliability and clean Terraform. |
| Writer | Writes pages: how the design works, decisions, runbooks. |
| Troubleshooter | Finds the cause of an error. |
| Architect | Works out one option or one part, to compare. |
| Your own agents | What you wrote in their file. |

Name one with **@**, for example "@Reviewer check the network and @Writer write a runbook with what comes out". Without a name, the agent of the chat decides whether it needs help.

- A card in the chat shows who works, who waits for whom and who is done. **Read the report** opens what an agent found.
- On the canvas you see each agent at the block it looks at.
- These agents read your design and report. Only the agent of the chat changes it, and it asks you first.
- Pages from the Writer go into the project's documents.

In the agent settings, **Model for the other agents** gives them a faster model, and **Other agents** under "Skills and tokens" switches them off.

## Start with nothing

Say what you want to build, also when nothing is open. CloudForge asks where it goes, makes the architecture and starts on your message.

For a whole project, several Builders write the parts at the same time and the Writer writes its pages, such as how it works and a runbook for the first deployment. You get one change to approve. The pages are filed when you accept it.

## Side questions

Ask something beside the chat, also while the agent works: type `/btw` and your question, or choose **Ask a side question** in the **...** beside the title.

- The answer comes in a panel beside the chat. The agent goes on with its work.
- A side question knows what was said in the chat. It can read your design, but it cannot change it.
- To give an answer to the agent of the chat, ask for that in the side question. CloudForge asks you before it is sent.

## Approve by itself

The agent asks before it changes something or runs a command. To let it go on without asking, press the shield above the message box or type `/approve`. **Auto** stays visible there while it is on. Press it again to be asked again.

It still asks:

- before a new model reads your architecture
- when a file has unsaved work
- when a value looks like a password
- before something from a side question is sent to the agent

It never deploys. You can undo a change it made.

## Your chats

The clock at the top opens the list. On a wide window it stays beside the chat.

- A dot marks a chat with something you have not read.
- **All projects** shows the chats of your other architectures too. Opening one takes you to that architecture.
- Move over a chat to rename or delete it. Deleting cannot be undone.
- **In use** means that an agent works on it. It opens as a copy.

The **...** beside the title renames the open chat, copies or saves it as Markdown, makes a copy to go on in, goes back to an earlier message, or deletes it.

## Several full agents

Use CloudForge Agents when several agents have to change things at the same time, or when Codex or Claude Code should work beside ours. Two things work differently there:

- **Ask for approval** and **Full access** are behind the hand in the message box, for each chat. An agent that another agent starts takes over that choice.
- `/btw` opens a copy of the chat beside it. That copy can change things, with the same permissions.

Type `@` in the message box there to name who takes a part:

- **Reviewer**, **Writer** and your own agents work inside the chat and report to it. They are the fastest.
- **Codex**, **Claude**, a second **CloudForge Agent** and other agents on your computer get a chat of their own. You can watch them, write to them and answer their questions there. Their report comes back to the chat that started them.

For example: "Design a web shop with a database. Let @Codex check the network, and @Writer write the runbook with what comes out." The agent you write to leads: it plans, builds, hands out the parts, starts one after another where a part needs an earlier one, and tells you at the end who did what.

**Agent Dashboard** at the left shows all agents: which ones need you, which ones work and which ones are done. A card says who leads the agent.
