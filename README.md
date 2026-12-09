# Advisor mode

English | [中文](README.zh.md)

A read-only second opinion inside any session. Turn it on with the **Advisor**
chip to the left of the composer, or with `/advisor on`. While it is on, a second
agent with its own context window reviews the work, and its opinion arrives as an
`<advisor_consult>` block before the main agent plans.

The main agent keeps the task, the files, and the final decision. The advisor can
read files, search the workspace, and look at the result images, but it has no
write, edit, or shell tool, so asking for a second opinion can never change
anything.

## What the advisor is shown (v3)

This is the part that decides whether the second opinion is worth anything.

| | v2 | v3 |
|---|---|---|
| Conversation | only the step's incoming user text, truncated at 4000 chars | the whole derived history: system prompt, every user message, the assistant's own text, every tool call and its result — budget `maxInputChars` (default 60000) |
| Result images | not sent at all | the most recent `maxImages` (default 4) images, as real image blocks |
| Timeout | 150 s | 300 s |

Why the conversation: an advisor handed only the current message cannot judge
anything. Asked during a follow-up ("b"), v2's advisor could only answer "what
does b refer to?" — it never saw the task.

Why the images: for a result the user looks at, the picture is the evidence, not
the agent's sentence about the picture. With images attached the advisor is told
to judge the latest image over the agent's description of it, and is given the
checklist that catches real defects — is every subject the user named present,
drawn the way that thing actually looks, with its parts attached where they
belong, or is something floating, cut off, overlapping or missing.

Both the conversation and the images are model inputs, so a **text-only advisor
model** cannot take the images. That case degrades instead of failing: the
consultation is retried once with the text alone, and the advisor is told plainly
that it has not seen the result, so it cannot claim the result looks right.

## Where the switch lives

The on/off state is a **logged session projection** named `advisor`, folded from
the `/advisor` command lifecycle (`command/run` → `command/done`). Consequences
worth knowing:

- It survives resume and fork, because it is part of the session log.
- It is per session, not per process.
- It needs no agent preset and no restart: the same plugin serves every session,
  and turning it on in one client is visible in another.

## Usage

| Action | How |
|---|---|
| Turn on / off | The **Advisor** chip left of the composer, or `/advisor on` · `/advisor off` |
| Bare toggle | `/advisor` |
| Pick the advisor's model | The chip's caret, or `/advisor model <provider>/<model>[/<effort>]` (spaced form avoids the ambiguity of a model id containing `/`) |
| Ask on demand | The agent calls the `advisor` tool with a specific question |
| Automatic review | On by default; one consultation at the start of each user turn |

The chip reads its state from the Host projection, so it never shows an
optimistic state: it reflects what the session log actually committed.

## Settings

The plugin's card in **Plugins** edits the Host config row `advisor-mode`:

| Field | Effect |
|---|---|
| `provider`, `model` | The advisor's own route. Empty inherits the calling session's model. |
| `reasoningEffort` | Empty means **the highest effort the advisor's model advertises** — `xhigh` where it exists, `medium` on a model whose ceiling is `medium`. Set it only to pin something lower: the runtime rejects an effort the model does not declare, which fails that turn's consultation. |
| `autoConsult` | Consult automatically on every turn. |
| `enabledByDefault` | Start **new** sessions with the advisor already on. |
| `timeoutSeconds` | Abandon one consultation after this long and continue without advice. |
| `maxInputChars` | Budget for the conversation transcript handed to the advisor. |
| `maxImages` | How many of the most recent result images to attach; `0` disables image review. |
| `persona` | The advisor's answer format. Its role and read-only limits come from the `advisor` preset. |

These fields are `volatile`, so a save applies to the next consultation without
restarting the plugin.

## Behaviour details

- **One consultation per user turn**, at step 1 of the turn, where the incoming
  messages are the user's own. Later steps and tool-continuation steps are not
  reviewed again.
- **Bounded wait.** A consultation is aborted at `timeoutSeconds`; the turn then
  proceeds without advice rather than failing.
- **Subagents never self-consult.** A session whose `header.origin` is `subagent`
  skips the automatic review, even if the projection says on.
- **Cancellation is honoured.** An aborted turn injects nothing.
- **A failure is visible, not silent.** A consultation that fails injects an
  `<advisor_unavailable>` block naming the reason, so the main agent cannot
  mistake "the advisor never ran" for "the advisor had no objection".
- **A long conversation is budgeted, not truncated blindly.** The system prompt
  and the first user message are always kept, the most recent messages are kept,
  and the dropped middle is marked with `[… N earlier message(s) omitted …]`.
- **Offloaded images are marked, not attached.** An image the request already
  dropped to save context appears in the transcript as
  `[image #k, dropped from the request to save context]` and is not re-sent.

## Install

```
plugin_manager: remove_bundle  dsh-advisor-mode   # only if already installed
plugin_manager: install_bundle file:<path to this folder>
```

Then confirm `list_plugins` shows `moduleName: dsh-advisor-mode` with
`fiberPhase: active`. Installing copies the folder; editing the source afterwards
needs a reinstall.

Requires DSH 0.2.x. On 0.1.x the settings surface uses a different API and the
card will not bind.

## Limitations

- **Same process, same provider account.** The advisor is a second agent, not a
  separate service; it consumes tokens like any delegation. A consultation sends
  the whole conversation plus the images, so it is not cheap on a long session.
- **Read-only by tool set, not by sandbox.** The advisor has no write or shell
  tool because its `advisor` preset declares only read and search. The file
  sandbox is unchanged.
- **Depth.** `maxDepth: 1` means the advisor cannot delegate further.
- **Review cadence.** One consultation per user turn. A failure mid-turn is not
  re-reviewed, and there is no "review before the final reply" pass yet.
- **Images are attached, not `@`-mentioned.** The advisor sees pictures already
  in the conversation; an image the agent never put in the transcript cannot
  reach it.

## Verify

Two scripts, no DSH runtime and no model call needed:

```
node verify/host-v3.mjs       # 58 checks: stubs the four DSH imports, drives a fake ctx
node verify/installed-v3.mjs  # 25 checks: resolves the real profile packages, imports the installed index.js
```