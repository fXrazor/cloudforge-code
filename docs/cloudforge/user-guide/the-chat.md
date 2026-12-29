# The chat

One agent works with you on the open architecture. It shows every change before it is made, unless you let it approve by itself.

## Your message

- **Enter** sends. While the agent works, your message waits for the end of the answer. **Ctrl+Enter** or **Send now** gives it to the agent at once. To make that the usual way, set **Follow Ups** in the settings of CloudForge's AI Studio to `now`.
- **+** adds a picture, a page or a resource. You can also paste a picture or drop it on the box. Four pictures fit in one message.
- **@** names a page or a resource. **/** shows the commands, for example `/rename`, `/copy`, `/review`.
- Not every model can look at pictures. The box says so, and **Choose another model** shows the ones that can.

## The answer

- One line sums up the steps the agent took. Click it to see each step.
- **Thought for 26 s** opens what the model was thinking, when it tells.
- The button under an answer copies it.
- When an answer is ready, or the agent needs you, and the chat is not in view, CloudForge tells you. The setting **Notify** switches that off.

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

## Several agents

Use CloudForge Agents for that. Two things work differently there:

- **Ask for approval** and **Full access** are behind the hand in the message box, for each chat. An agent that another agent starts takes over that choice.
- `/btw` opens a copy of the chat beside it. That copy can change things, with the same permissions.

**Agent Dashboard** at the left shows all agents: which ones need you, which ones work and which ones are done. A card says who leads the agent.
