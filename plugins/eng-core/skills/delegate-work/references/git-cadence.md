# Git cadence for delegated, phased work

## The rhythm: commit per step, push once per phase

For any multi-step or phased plan:

- Make **one focused commit per logical step**, with a clear conventional-commit message.
- **Push once, at the end of the phase** — not once per step.

Why: a reviewer reads the work as a sequence of clean, self-contained commits, and each commit
should be independently intelligible. But pushing per step churns the remote, spams CI, and
fragments the review surface. One push per phase keeps both sides tidy.

This is the same rule as *one phase, one commit* in the skill body, seen from the other end: a
phase's parallel handbacks are reviewed, then committed together as that phase's step; the phase
boundary is also the push boundary.

## The orchestrator commits, not the subagents

Subagent briefs say **no commits**. The orchestrator commits after reviewing the handback against
the brief. Two reasons:

1. Review has to happen against an uncommitted diff, so rejecting work is `git checkout`-cheap
   rather than a revert.
2. An agent that can commit can commit *in the wrong place*. This has actually happened: an
   under-constrained agent committed a correct edit onto an active feature branch in the main
   checkout rather than its assigned worktree.

If a subagent must run git at all, restrict it to read-only inspection (`status`, `diff`, `log`,
`show`).

## Pre-push gates change the cadence

Many repos run the full test suite on a pre-push hook. Consequences to plan around:

- A red test **blocks the push**, so the phase-end push is also the phase-end gate. Fix reds before
  re-pushing rather than bypassing the hook.
- Never pass `--no-verify` (or the equivalent signing/hook bypass) unless the human explicitly asks
  for it. The hook is a gate; routing around it is the same defect class as working around a
  human-gated sentinel.
- Because the push runs the suite anyway, budget time for it at the phase boundary — it is not a
  free operation.

## Which commands the orchestrator runs itself

Running a single git command is cheaper than spawning an agent to run it. Branch creation, commits,
and the phase-end push stay with the orchestrator. Anything that requires reading and judging
output at length — triaging a red suite, assembling evidence — gets delegated (see
`tiering-matrix.md`).

## Checklist before the phase-end push

- [ ] Every handback in this phase reviewed against its own brief.
- [ ] Tree diffed — only the instructed changes landed (especially after any agent resume).
- [ ] No stray commits from subagents; no unexpected files staged.
- [ ] One commit per logical step, each message describing the step, not the phase.
- [ ] Project verification gate green (read the gate order from the project's Definition of Done).
