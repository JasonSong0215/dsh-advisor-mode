# Advisor mode

## What it does

Adds a read-only advisor that **any** session can switch on. While it is on, a
second agent with its own context window reviews the work, and its opinion
arrives as an `<advisor_consult>` block before the main agent plans.

The advisor can read files, search the workspace, and look at the result images.
It has no write, edit, or command tool, so consulting it can never change
anything. The calling agent keeps the task, the files, and the final decision.

## What the advisor is shown

The whole derived conversation — system prompt, every user message, the
assistant's own text, every tool call with its result — under a character budget
(`maxInputChars`, default 60000). Over budget, the system prompt and the first
user message are always kept, the most recent messages are kept, and the dropped
middle is replaced by `[… N earlier message(s) omitted …]`.

Plus the most recent `maxImages` (default 4) images in that conversation, sent as
image blocks rather than paths. An image the request already offloaded to save
context is marked `[image #k, dropped from the request to save context]` and not
re-sent.

Two rules ride along with the images, and they are what make a visual review
worth anything:

- **Images over description.** The picture is stronger evidence than the agent's
  own sentence about the picture; judge by the latest image, not by what the
  agent says it built.
- **A concrete checklist.** Is every subject the user named present, and drawn
  the way that thing actually looks — its real shape, and the real layout of its
  parts against each other? Is each part attached where it belongs — wheels on
  the ground, hands on the handlebar, text inside its box — or is something
  floating, cut off, overlapping, or missing?

The advisor is asked to answer in three parts: requirements (each against the
user's own words, with evidence), risks (each with how to check it now), and
earlier advice (acted on, rejected with a reason, or dropped). Silence is
allowed: "if the agent is on track, say so in one line and stop".

## Text-only advisor models

The conversation and the images are both model inputs, so a model whose
`inputModalities` excludes `image` cannot take the images. The runtime refuses
such a child with `MODEL_DOES_NOT_SUPPORT_IMAGES`. The plugin catches exactly
that and retries once as text, swapping in a rule that says plainly *images do
not reach you in this session; say that you have not seen the result* — so the
advisor cannot claim a picture it never saw looks right. Any other failure is
raised, not retried, so a broken route is never masked as a degradation.

## Switching it on

Two entry points, both operating the same logged state:

- The **Advisor** chip to the left of the composer.
- `/advisor on`, `/advisor off`, or bare `/advisor` to toggle.

The chip's on/off state is read from the Host `advisor` session projection,
which folds the `/advisor` command lifecycle out of the session log. It
therefore survives resume and fork, is per session, and needs no restart.

The advisor's model can be set per session with `/advisor model <provider>/<model>`
(or `<provider> <model> [effort]`, which is unambiguous when a model id contains
a `/`). A per-session route wins over the profile config; empty falls through to
the profile, so a global default still applies.

## Automatic review

On by default: one consultation at the start of each user turn, at the step
where the incoming messages are the user's own. Later steps and tool
continuations are not reviewed again.

A consultation is bounded by `timeoutSeconds` (default 300); on timeout the
advisor is aborted and the turn proceeds without advice. Cancellation of the turn
is honoured, and a session whose `header.origin` is `subagent` never consults
automatically, so an advisor cannot recursively consult itself.

A consultation that fails injects an `<advisor_unavailable>` block naming the
reason. It is deliberately not silent: silence would read as "the advisor looked
and had no objection", which is the opposite of what happened.

## Settings

The plugin row in **Plugins** edits the Host config row `advisor-mode`:

| Field | Default | Meaning |
|---|---|---|
| `provider` | empty | Advisor provider id; empty inherits the session route. |
| `model` | empty | Advisor model id; empty inherits the session route. |
| `reasoningEffort` | empty | Empty means the highest effort the advisor's model advertises, resolved through `llm.resolveModelInfo`. The runtime *rejects* an effort a model does not declare (`unknown reasoning effort for provider/model`), which would fail every consultation, so "highest" is computed per model instead of hardcoded to `xhigh`. An unreadable capability falls back to the provider default rather than guessing. |
| `autoConsult` | `true` | Consult automatically on every turn. |
| `enabledByDefault` | `false` | Start new sessions with the advisor on. |
| `timeoutSeconds` | `300` | Abandon one consultation after this long. |
| `maxInputChars` | `60000` | Budget for the conversation echoed to the advisor. |
| `maxImages` | `4` | Most recent result images to attach; `0` disables image review. |
| `persona` | built-in | The advisor's answer format (the three-part checklist above). |

All but `persona` are `volatile`, so a save applies to the next consultation
without restarting the plugin.

The settings card shows this row only under DSH 0.2.x's rules: a schema exists,
the fiber is active, and at least one field is `.volatile()`. There is no
`ctx.settings.register` in 0.2.x — that was the 0.1.x API.

## Limitations

- **Same process and provider account.** The advisor is a second agent, not a
  separate service; it consumes tokens like any delegation. Sending the whole
  conversation plus images is not cheap on a long session.
- **Read-only by tool set, not by sandbox.** Its `advisor` preset declares only
  read and search. The file sandbox is unchanged.
- **No further delegation.** The advisor runs at `maxDepth: 1`.
- **One advisor per turn.** A long turn with many steps is reviewed once at its
  start, not at every step, and there is no separate "review before the final
  reply" pass.
- **Images must already be in the transcript.** The advisor sees pictures the
  conversation carries; one the agent never put there cannot reach it.

## Install and verify

```
plugin_manager: remove_bundle  @local/dsh-advisor-mode
plugin_manager: install_bundle file:<path to this folder>
```

`list_plugins` must then show `moduleName: @local/dsh-advisor-mode` with
`fiberPhase: active`. Installing copies the folder, so editing the source
afterwards needs a reinstall.

```
node verify/host-v3.mjs       # 58 checks against a fake ctx, DSH imports stubbed
node verify/installed-v3.mjs  # 25 checks against the real profile packages
```