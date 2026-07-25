---
name: issue-tracker
description: Applies the assess-first gate before anything reaches a tracker — minor or in-stream findings get fixed inline in the current PR, and a NEW issue is raised only when a finding is BOTH substantial AND unrelated. Use whenever raising, filing, labelling, triaging, closing, or updating an issue; whenever deciding WHETHER something found mid-work deserves an issue at all; when moving a ticket's status or opening a PR that resolves one; and when folding issues into an epic. Triggers on "file an issue", "raise a ticket", "should this be an issue", "label this", "triage the backlog", "update the board", "close these into the epic", and on every review, QA, or security finding that has to be routed somewhere. Reads project coordinates from `.claude/issue-tracker.json` and degrades gracefully when there is no config, no board, or no `gh`.
---

# Issue Tracker

A backlog is only useful if everything in it needs its own tracking. The failure mode this skill
exists to prevent is not "we forgot to file something" — it is a board so full of found-in-passing
minutiae that the three items that actually matter are invisible. So the first decision is never
*how* to file. It is **whether to file at all.**

## 1. The assess-first gate

Before opening any issue, make a brief assessment.

**DEFAULT — fix it inline, do NOT file — when the finding is minor OR related to the stream of work
you're already in.** This covers smells, small bugs, weak or stale tests, missing assertions, and
one-line robustness gaps noticed in passing.

- Fix it in the **same PR** as the current stream, in its **own commit** — independent and clearly
  messaged, so it stays reviewable and revertible on its own rather than smuggled into an unrelated
  change. Several related fixes in one PR is fine, and strictly better than spawning issues.
- If it maps to an **existing** open issue, close that issue with a note pointing at the PR or
  commit. If no issue exists, the commit message and a line in the PR description *are* the record
  — never open an issue just to close it.

**Raise a NEW issue only when the finding is BOTH:**

1. **Substantial** — big enough to warrant its own review, design, or phased breakdown, not a
   fix-in-passing; **and**
2. **Unrelated** — it belongs to a different stream, so folding it into this PR would muddy the
   change.

Edge cases: *substantial but related* → fix it in the stream if it's in scope, otherwise flag it to
the human (it may need its own PR or epic). *Minor but unrelated* → still prefer a quick inline fix
plus a note; file only if you genuinely can't touch it safely from here. When unsure, **bias to
fix-and-note over file.**

This gate applies to findings from every source — your own review pass, a subagent handback, a QA
run, a security sweep. A reviewer that files five tickets for five one-line fixes has not been
thorough; it has moved work from a diff into a queue.

## 2. Where the project's coordinates come from

Everything project-specific — repo, board, statuses, label vocabulary — is read from an optional
`.claude/issue-tracker.json` in the target project. Never hardcode it, and never carry it between
projects.

```json
// EXAMPLE ONLY — illustrative values, not defaults to copy blindly
{
  "repo": "owner/name",
  "board": 4,
  "statuses": ["Backlog", "Next", "In Progress", "Needs Verification", "Done"],
  "kinds": ["bug", "enhancement", "epic", "inconsistency", "proposal"],
  "areaPrefix": "area:",
  "typePrefix": "type:",
  "boardScript": "scripts/board-status.mjs",
  "ghPath": "gh"
}
```

| Key | Meaning |
|---|---|
| `repo` | `owner/name` passed to every `gh` call as `-R`. |
| `board` | Project-board number for triage and status. Omit if the project has no board. |
| `statuses` | Ordered status values, first = newly-filed default, last = terminal. |
| `kinds` | The kind-axis vocabulary. Exactly one per issue. |
| `areaPrefix` / `typePrefix` | Label prefixes for the other two axes. |
| `boardScript` | Helper that sets an item's status by issue number + status name. |
| `ghPath` | Full path to the `gh` binary when it isn't on `PATH` (common on Windows). |

If the project also keeps a `.claude/guardrails.json` or a `CLAUDE.md` tracker section, those stay
authoritative for anything they cover; this config is only for tracker coordinates.

## 3. Graceful degradation — three modes

Detect the mode once, at the start, and say which one you're in when you report back.

**Mode A — config present.** Full behaviour: three-axis labels from the configured vocabulary,
board triage, status lifecycle via `boardScript`, verification comments on PR open.

**Mode B — no config, but `gh` works and the repo is detectable.** Light mode. File and update
issues with sensible kind labels **only** — and only kinds that already exist in the repo
(`gh label list`). No board moves, no invented `area:` / `type:` taxonomy, no status transitions.
Offer to write an `.claude/issue-tracker.json` if the repo turns out to have a richer taxonomy
already; don't create one silently.

**Mode C — neither.** File nothing. Carry findings in the **PR description** instead, under a
`## Findings` or `## Deferred follow-ups` heading, one line each with enough context to act on
later. Then say explicitly that this is what you did and why — a human who expected tickets needs
to know none were created.

**Never invent labels, boards, or statuses that aren't in the config or already present in the
repo.** Creating a plausible-looking `area:` label in a repo that doesn't use them makes the
taxonomy worse, not better. If a needed label doesn't exist, use the closest existing one and flag
the gap.

## 4. The three-axis label pattern

Where a project defines a taxonomy, every issue carries three axes:

| Axis | Mechanism | Cardinality |
|---|---|---|
| **Kind** | unprefixed label from `kinds` | exactly **1** |
| **Area** | `<areaPrefix>*` label — what it touches | **≥1** |
| **Type** | `<typePrefix>*` label — the nature of the work | **≥1** |
| **Status / priority / size** | board **fields**, not labels | set at triage |

The reason kind is single-valued and the other two aren't: kind decides the issue *template* and
how the item is read at a glance, so ambiguity there is expensive. Area and type describe surface
and discipline, and real work genuinely spans both — a wrong figure that also needs an API change
is legitimately two type labels. Apply all three axes or none; a half-labelled issue is worse than
an unlabelled one because filters silently miss it.

Never file an issue missing an axis the project defines. If the area is unclear, pick the closest
one rather than the catch-all; reserve any cross-cutting area for genuinely app-wide items.

See `references/taxonomy-template.md` for defining a project's vocabulary from scratch.

## 5. Status lifecycle — drive it, don't wait to be asked

When a board is configured, move the ticket yourself as work progresses. A board that only a human
updates is a board that is always wrong.

| Transition | When |
|---|---|
| → default status (first in `statuses`) | Issue filed, not yet scheduled. |
| → queued status | Scheduled to be picked up next. |
| → in-progress status | Work starts — branch created, implementation begins. |
| → verification status | **The PR is opened** — move it *and* post the verification comment. |
| → terminal status | PR merged and verification confirmed. |

Set status via the configured `boardScript`. If a status transition fails because a permission gate
blocks it, don't route around the gate — bank the rest, and hand the human the exact one-line
command to run.

## 6. The verification comment (post on PR open)

Moving a ticket to "needs verification" without saying *what to verify* pushes the work of
reconstructing scope onto whoever picks it up. Post this scaffold as an issue comment, filling only
the bracketed parts from the issue's own scope and labels. Keep each section to a few bullets.

```
**Needs Verification** — PR: #<pr-number>

**Progression — verify the new behaviour**
1. [step that exercises what this issue changed, on <surface>] → expect [result]

**Regression — verify nothing nearby broke**
- [adjacent existing flow that must still work]

**Visual checks** _(include only for UI / accessibility work)_
- Light + dark mode · narrow and wide widths · keyboard focus order

Move to <terminal status> once verified, or comment findings to send it back.
```

Progression and regression are both mandatory; the visual block is included only when the change
touches UI. In Mode C, the same three sections go in the PR description instead.

## 7. Epics — folding, routing, and the closeout phase

**Folding existing issues in.** When an epic covers issues already in the backlog, *collapse* them
— don't leave open cross-references, which rot into duplicates. Absorb each issue's full
substantive content into the owning phase's body under an **"Absorbed from folded issues"** section
with `From #<n>` attribution so nothing is lost; **verify the absorption before closing**; then
comment on the original naming the epic and absorbing phase, and close it as a duplicate.

**Routing findings raised mid-epic.** Apply the assess-first gate first — minor or related items
are fixed inline in the phase. Only items substantial enough to need their own tracking get filed,
and then route by impact:

1. **Now** — resolve in the current phase if it blocks or is required for what's being built.
2. **A future phase** — if it should wait for later development, or is closely tied to another
   phase, add it to that phase's scope so it's owned there rather than at the end.
3. **The closeout phase** — if it fits neither and was simply found along the way.

**Every epic ends with a loose-thread closeout phase.** It holds the category-3 incidentals plus
any category-2 item that never actually landed in its phase. It's only done when each item is
resolved *or* explicitly deferred with a stated reason. Items already fixed inside an earlier phase
are not re-listed.

**Exception:** a finding large enough to warrant its own epic and phased breakdown spins out as a
new epic rather than being folded into the closeout — note the hand-off in both directions.

## 8. Updating and reclassifying

When scope shifts — a "visual" item turns out to need a backend fix — re-check the labels rather
than letting the original classification stand. Add and remove in one edit, and say in a comment
why the classification changed; a silently relabelled issue looks like someone else's mistake later.

## References

- `references/gh-commands.md` — `gh` CLI patterns for creating, editing, commenting on, and closing
  issues, plus label operations and project-board item moves, all with config placeholders. Load
  when actually running a tracker command.
- `references/taxonomy-template.md` — template for a project to define its own three-axis
  vocabulary, statuses, and matching `.claude/issue-tracker.json`. Load when onboarding this skill
  into a project that has no config yet.
