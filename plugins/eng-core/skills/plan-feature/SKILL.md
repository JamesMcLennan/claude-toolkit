---
name: plan-feature
description: Plans features, epics, and refactors like a senior architect — read the existing code first, frame the change as today-vs-proposed-vs-inconsistencies, then decompose it into independently shippable phases with their own gates. Use BEFORE writing any non-trivial code, and whenever the user says "plan this feature", "how should we build X", "break this into phases", "create an epic", "design this refactor", or "what's the approach" — and when turning a rough idea or a stale ticket into a written spec someone else will execute. Also use when scoping a removal, migration, or rename. Do NOT use for trivial single-file changes, one-line fixes, or work already specified phase-by-phase.
---

# Plan a Feature

A plan is worth more than the code it produces, because a bad plan turns into rework at every
layer downstream of it — schema, API, UI, tests. The habits below exist to catch a wrong
direction while it's still cheap to change: before a line of implementation exists.

Pair this with `delegate-work` for routing the resulting phases to agents and model tiers, and
with `review-diff` for the mirror-image discipline once code exists to review.

## 1. Read before you plan

Find the existing implementation before proposing a new one. A plan that doesn't name the files
it read is a guess wearing a plan's clothes — and guesses about "how this probably works" are
exactly where a weaker model invents a parallel code path instead of noticing one already
exists.

Count the consumers by search, not by memory or by what the ticket says. A renaming epic once
shipped its ticket claiming four call sites; the actual repo held 56 occurrences across ten
files, including tests, fixtures, doc comments, the style guide, and the project's own agent
instructions. Docs and instruction files are consumers too — grep them.

Reuse-or-refactor is the default: prefer extending an existing helper over adding a second one
that does almost the same thing. A second copy of a calculation is a bug factory — the two
copies don't share a fix, so they drift independently the first time either one changes. Treat
"consolidate duplicated calculations onto one shared helper" as standing policy, not a
nice-to-have. For UI, look first for an existing component or pattern to reuse; if none fits,
introduce one *and* refactor the nearest neighbours to adopt it, or you've just created the
second copy yourself.

Only propose new code once you can say specifically why the existing code can't stretch to cover
the new case — wrong layer, wrong inputs, would break an existing caller. "It felt simpler to
start fresh" is not that reason.

## 2. Present the plan in plain language

Every plan for non-trivial work has three parts, in this order, and none of them is optional.
Deliver all three *before* asking for approval — a reviewer who has to reconstruct the delta
from a code sketch will approve things they didn't mean to.

- **TODAY** — what exists right now, described in words a non-author would understand. Not a
  code dump — the behaviour and the data flow.
- **PROPOSED** — what changes, and the reason for each change. Tie every change back to the
  request; a change nobody asked for belongs in Inconsistencies, not here.
- **INCONSISTENCIES** — everything contradictory, stale, or surprising you noticed while
  reading, even when it's out of scope for this task. Say what's inconsistent *today* and what
  will still be inconsistent *after* the change lands. List each explicitly and, if the project
  has an issue tracker, file it. Do not quietly fix it and do not quietly ignore it — both hide
  the finding from the person who'd want to know.

Basic language, not jargon. Why this shape specifically: a human adjudicates a delta fastest
when it's spelled out as before/after, and the inconsistencies list is the mechanism by which
drift gets caught early instead of six phases later when it's expensive. If you can't fill in
TODAY, you haven't read enough yet — go back to step 1.

Make "branch off the current branch" the first step of the plan, so the branch the reviewer is
sitting on stays clean while the work happens.

## 3. Decompose into phases

For a feature that spans more than one sitting:

- **One phase per genuine unit of work**, each independently shippable and tested *within
  itself* — happy path, failure path, edge cases. A test deferred is a gap that becomes
  permanent, because the phase that was supposed to "come back for it" rarely does.
- **If the project uses an issue tracker**: one epic issue plus one sub-issue per phase. The
  epic body is the home for locked decisions and resolved open questions; each phase sub-issue
  is a standalone brief that reads correctly on its own, with no memory of the planning
  session. Minor work folds into the most relevant phase issue rather than earning its own.
- **Branching**: one long-lived feature branch off the trunk, with a sub-branch per phase that
  merges back into it. Commit per step; push once the phase is complete.
- **Drift-review checkpoints** when there are more than about three phases: one after the
  architectural keystone lands and one before the final merge. They audit duplicated logic,
  dead code, design-system drift, coverage gaps, and architectural consistency, must be green
  before the next phase starts, and any new standard they surface gets written into the
  project's style guide — not just fixed in the one file where it was noticed.

### Removal, migration, and rename phases

These phases are judged by a different measure, so state the measure when you propose one:

- **Product code goes down.** Tally what's removed against what's added and state the expected
  net-negative up front. If a cleanup phase adds product LOC, it isn't a cleanup.
- **Tests grow, and are extensive but valid.** Migrate the still-valid cases out of deleted test
  files rather than dropping them, and add real coverage for the changed code path and every
  downstream consumer — not mundane or duplicated cases padding a count.
- **Skip expensive end-to-end tests on surfaces about to be reworked.** If a later phase will
  rebuild a screen, tests written against today's version of it are thrown away on arrival.
  Ask which surfaces are slated for near-term rework, cover everything else affected instead.

### Every epic ends with a closeout phase

Decide where a mid-epic finding goes the moment it's noticed, not at the end. File it, then
route by impact:

1. **Now** — fix it in the current phase if it's blocking or required for what you're building.
2. **A later phase** — if it's closely tied to work already scheduled there, add it to that
   phase's issue and handover so it's owned where the context lives.
3. **The closeout phase** — if it's neither, just something spotted in passing.

The final phase of every epic is that closeout: it carries the incidental items plus any
later-phase item that didn't land in its phase, as an explicit checklist. It is only done when
each entry is resolved or explicitly deferred with a recorded reason. If something raised
mid-epic turns out to be epic-sized itself, spin it out as its own epic rather than folding it
into the closeout — note the hand-off in both places.

## 4. Architecture decision tests

Answer these on the record, in the plan, rather than carrying them as a vibe in your head:

- **Where does logic live?** If it computes something, it belongs in a domain/service module,
  and the transport handler stays a thin shell: authenticate → authorise → validate input →
  call the domain function → serialise the response. Test it with: "could a unit test exercise
  this without going through HTTP?" If no, the logic is in the wrong layer.
- **One source of truth per computation.** If client and server both compute the same figure,
  they *will* diverge — not might, will, because the two implementations stop being edited
  together the moment they're written twice. One project accumulated four separate
  client/server divergences in a single family of figures, every one created this way, and the
  fix-forward was a multi-phase effort to make the server the sole authority. Pick the one
  authority up front instead of discovering the drift from a user's screenshot.
- **Duplication earns a shared helper at the third occurrence — the second if it's money,
  units, dates, or permissions.** Arithmetic drifting between two call sites in those domains
  is worse than almost any other duplication, because it stays silent until someone reconciles
  against reality.
- **Spin out vs. fold in.** Fold a raised item into the current phase if it's small and lives on
  the same surface. Spin out a separate issue if it changes a contract, reaches into another
  surface, or is big enough to be its own epic.
- **Net-positive LOC is fine only when it's well-engineered** — single responsibility, testable
  in isolation, readable without the author's context in your head. If it isn't, that's a signal
  to simplify, not a reason to shrink the feature. Apply KISS/YAGNI to *scope*, not to quality:
  don't build for a hypothetical future need, but do design seams (a swappable interface, a
  narrow function boundary) rather than betting the feature never grows.
- **Cost rule.** Default to deterministic, free, self-hosted logic. Any paid or external
  provider — a model call, a hosted service — goes behind a swappable, config-selected adapter,
  so changing provider later is a config change, not a refactor.

## 5. Scope control

State what the plan is explicitly *not* doing, in the plan itself — not left implicit. Every
item you defer becomes a tracked issue immediately, with the reason for deferring recorded on
it. "We'll remember to come back to this" is precisely how a thread gets lost: the plan is the
last place anyone will reliably look for it, so the tracker has to be where it actually lives.
If the project has no tracker, the deferrals list belongs in the banked plan file (§6) and gets
restated in the pull request description.

If the thing you're deferring is itself a sign that the standing instructions — README, style
guide, agent definitions — are out of date, say so and run `instruction-audit`; that's a
separate audit, not a code change.

## 6. Bank the plan as a file

Whenever the work will outlive the current session — a multi-phase epic, a spec another agent or
another person will execute, or a ticket whose body has drifted from the code — write the plan
to a file in the repo and load `references/plan-file-template.md` for the structure.

The template exists because a banked plan has to answer one extra question a live conversation
doesn't: *what changed between the ticket being written and now?* Record each correction with
how you verified it and when, so the next reader knows which claims were checked and which were
inherited. Also record the rejected alternatives and why — without them, the first reviewer to
have the same idea you already discarded re-litigates it for free.

Load the template when: writing a spec for someone else to execute, re-verifying a ticket older
than a few weeks, or planning anything with three or more phases. Skip it for work you'll finish
in the same session.
