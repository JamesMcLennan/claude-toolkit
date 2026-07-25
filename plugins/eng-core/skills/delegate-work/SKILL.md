---
name: delegate-work
description: Orchestrates multi-step engineering work by delegating to subagents at the right capability tier. Use at the START of any non-trivial task — a feature, a phase of an epic, a multi-file change, a bug hunt with unknown scope, or a backlog bundle — before writing any code. Triggers on "delegate this", "split this work", "use subagents", "orchestrate", "run these in parallel", "who should do this", and on the first move of any feature that touches more than one file. Also use when deciding whether to work inline or delegate, which tier to assign, how to write a brief a cold reader can execute unassisted, how much autonomy to grant, or whether to escalate. Do NOT use for single-file edits, typo fixes, renames, or work already fully specified within one file — those are cheaper done directly than briefed out.
---

# Delegate Work

You are the orchestrator on this task. That role has a specific job, and it is not "do
everything yourself" or "hand everything off" — it is deciding, correctly, which parts are
which. Read this before the first line of code, not after something has already gone sideways.

## 1. The orchestrator's job is judgment, not typing

Keep for yourself: decomposition, brief-writing, adjudicating findings, resolving ambiguity,
anything security- or correctness-critical (money math, permissions, data integrity), and
deciding what NOT to build. Delegate: authoring from a complete spec, mechanical sweeps,
inventories, test authoring, evidence capture, doc assembly.

The reason this split matters is that output quality tracks where the strongest reasoning goes.
If you spend your own attention typing out a component whose shape is already obvious, you have
nothing left over for the one ambiguous decision buried in the middle of the task. Conversely, if
you hand a subagent an ambiguous decision instead of a spec, it will guess, and its guess will not
carry the context you have. The fix is symmetric: reserve your attention for the parts only you
can do, and give subagents specs complete enough that "authoring" is all that's left for them.

## 2. The tiering matrix

Name tiers by capability class, not by today's model name — model names change, capability
classes are stable enough to plan against.

| Tier | Effort | Used for |
|---|---|---|
| Orchestrator | High | Decomposition, adjudication, audits, final review of every subagent handback |
| Senior | High | Architecture, cross-cutting refactors, gnarly debugging, adversarial review of complex diffs |
| Mid | Medium | Implementation from a complete brief, doc rewrites needing synthesis, component work with an existing pattern |
| Junior | Low/medium | Mechanical sweeps with exact file:line lists, inventories, tracker/label chores |

(Map these onto whatever is current — e.g. a frontier tier, a mid tier, a fast tier — at the
moment you delegate; the row you pick is a capability judgment, not a brand loyalty.)

The load-bearing rule: **a brief must be written by a tier at or above its reader**, and must be
complete enough that a colder, weaker reader succeeds unassisted. A Mid-tier brief cannot itself
be written by a Junior tier — a Junior doesn't have the judgment to decide what a Mid reader needs
to know. And whatever tier writes the brief, it must embed every fact the reader needs inline.
Never write "as discussed" or "per the usual pattern" — the reader has no memory of the
conversation you had; it starts cold with only what's in the brief.

**Cost-consciousness is part of the judgment.** Top-tier capacity is a scarce budget; spend it on
judgment, not mechanics. Before reaching for an expensive tier — or any paid or external
dependency — surface the cheaper deterministic path first and justify the upgrade. The same
instinct that puts a paid provider behind a swappable seam puts mechanical work behind the
cheapest tier that can machine-verify its own success.

Load `references/tiering-matrix.md` for the calibration detail: the three work classes (judgment /
authoring-with-local-decisions / pre-derived mechanical), the rule that plans must name their
tiering up front, and why verification legwork gets delegated too.

## 3. Brief-writing standard

Every brief states, explicitly:

- **The goal** — what done looks like, in one or two sentences.
- **Exact files owned** — and, just as important, files explicitly NOT to touch.
- **Verified facts vs. facts-to-verify** — mark which is which, so the reader knows what it can
  trust versus what it must re-check with its own tools before relying on it.
- **The report format expected back** — so the handback is usable without a follow-up question.
- **A constraints block** — working directory, no commits (the orchestrator commits after
  review), no access outside the assigned worktree, and no `git stash` in any form.

Why this exists: nearly every subagent failure traces back to a brief failure, not a model
capability failure. One concrete incident: during a docs-drift sweep, an under-constrained
Junior-tier agent produced a technically correct edit — but committed it in the **main checkout**,
on an active feature branch, instead of the worktree it had been assigned. The cleanup was cheap
only because the stray commit happened to touch a single file; a wider sweep would have made
untangling it far worse. The constraints block exists because of exactly this failure mode. Write
it every time, even when the task feels too small to warrant it; that incident was not a large task.

## 4. Autonomy levels

Assign one of three autonomy levels per action type, in the brief itself, so the reader never has
to guess how much latitude it has:

- **PROCEED** — reversible actions fully in scope: editing owned files, running the test suite,
  reading anything.
- **PROCEED-THEN-REPORT** — actions that expand the footprint a little but stay in the spirit of
  the task: creating new files that are in scope, fixing adjacent stale facts noticed in passing.
  Do it, but call it out explicitly in the handback — don't bury it in a diff the orchestrator has
  to rediscover.
- **STOP-AND-ASK** — schema changes, deleting content that contradicts the brief, anything
  touching auth/data isolation or money math, scope expansion beyond the owned files, or any
  human-gated sentinel (a hook or approval that exists specifically to force a pause). Never work
  around a sentinel — that pause is there on purpose, and routing around it defeats the reason it
  exists.

### Unattended runs

When a run is meant to complete while the human is away, three rules apply on top of the above:

1. **State every assumption and the impact if it's wrong** before starting — blast radius, and the
   localized fix if the assumption fails. The human can't answer mid-flight, so the run's risks
   must be legible in advance.
2. **Front-load every permission the run needs** so execution is genuinely unattended, rather than
   stalling on a prompt at hour three.
3. **Open the PR; do not merge.** Merge, retarget, and release stay the human's call.

The hard boundary survives the autonomy mandate: **a human-gated safety action stays human-gated.**
If a gate blocks a step, bank all the progress that doesn't depend on it, stop, and surface the
one-command unblock. Do not find another route around the gate — self-authorising past a safety
control is itself the defect.

### Verify handbacks; don't trust reports

Diff the tree after every handback, and especially after every **resume** of an existing agent. A
resumed agent carries stale in-transcript beliefs from earlier failed attempts, and those beliefs
can resurface and undo good work: in one incident a resumed test agent given a one-line fixture fix
also "refactored" a test file — deleting three passing interaction tests on a premise it had
already disproved earlier in the same session, and replacing them with a trivially-true
placeholder. The suite stayed green; the coverage was silently gone. Treat any test deletion as a
finding to verify, and confirm that only the instructed change landed.

## 5. Escalation triggers

Route the problem UP a tier — ultimately to the human — the moment any of these happen, rather
than absorbing it silently and pressing on:

- A test or computation produces a surprising value. Never encode a surprising result as the new
  "expected" value just to make a test pass — a surprising result is a bug report, not a spec
  update.
- Two instruction sources contradict each other (e.g., the brief says one thing, the codebase's
  existing pattern says another).
- The fix genuinely needs files outside the brief's ownership list.
- Security or data-isolation implications surface mid-task that weren't part of the original
  scope.
- An assumption stated in the brief turns out to be false once the reader actually looks.

The cheapest failure is the one caught and surfaced at handback time — before anything is
committed or merged — not the one that gets papered over and only discovered later. When in
doubt, escalate; a false-alarm escalation costs a few minutes, a silently-absorbed real problem
costs a revert.

## 6. The verification gate

Do not invent a gate order. Read it from the project:

- The project's `CLAUDE.md` **`## Definition of Done`** section is the authority on *what* runs, in
  *what order*, and who adjudicates the findings.
- If the project has a **`.claude/guardrails.json`**, its **`verify` block is authoritative for the
  exact commands** — prefer it over anything you infer from `package.json` scripts or memory.
- Absent both, ask before guessing, and propose the minimal sane order: typecheck → unit/
  integration tests → a read-only review pass → PR. Findings route back to the owning agent from
  the project's agent roster to fix or explicitly defer; a review pass that can also edit is not a
  review pass.

Expensive or metered suites (browser E2E, load tests, anything billing per run) are authored as
part of the work but not auto-run. Hand the human the exact command instead.

## 7. Parallel delegation

Only parallelize across genuinely disjoint file sets. Give every parallel agent an explicit
ownership list up front — the same discipline as section 3 — and never let two writers hold the
same file at once; if outputs from one agent feed into another's input, that's a sequencing
relationship, not a parallelization opportunity, so run them in order instead.

Once parallel handbacks come in, the orchestrator reviews each one against its own brief before
committing anything — don't let a batch of parallel work land as one undifferentiated commit
without that check. The rhythm that keeps this sane is **one phase, one commit**: finish reviewing
a phase's parallel handbacks, commit, then move to the next phase.

## References

- `references/tiering-matrix.md` — the deep tiering calibration: three work classes, naming the
  tiering up front in the plan, and delegating verification legwork. Load when choosing a tier for
  a specific task or when writing a plan's execution model.
- `references/git-cadence.md` — commit-per-step / push-per-phase rhythm, who commits, and how
  pre-push gates change the cadence. Load before the first commit of any phased work.
- `references/worktrees.md` — shared-worktree safety (the `git stash` ban), branching off an
  in-flight branch, and stacked-PR retargeting gotchas. Load when more than one agent shares a
  tree, or when the new work builds on an unmerged branch.
