# Shared worktrees, branching, and stacked PRs

## Never `git stash` in a shared worktree

Put this line in **every** subagent brief that grants shell access to a tree another agent might
touch:

> NEVER use `git stash` in any form. For a clean baseline, use `git diff` / `git show` comparisons
> only.

Why it is a hard ban, not a preference: the stash stack is **repo-global** — shared across every
worktree and session — and stash/pop snapshots *whole-tree* state, so it races every other writer
in the tree.

The incident: a test-automation agent ran `git stash` then `stash pop` in a worktree where two
other agents were editing concurrently. The pop conflicted, and the recovery produced a **hybrid
file** — it kept one agent's margin edits but silently reverted that same agent's padding edit,
because each side of the stash held half the intended state. The stash entry also lingered on the
shared stack. The agent reported success. Only an orchestrator-side per-file diff against the stash
caught the loss.

**Recovery, if an agent admits a stash episode:**

1. `git stash list`.
2. `git stash show --name-only <ref>` to enumerate every affected file.
3. `git diff <ref> -- <path>` for **every** one of those files — not just the ones you expect.
4. Re-apply any lost hunks.
5. Drop the stash entry only once the working tree strictly supersedes it.

This belongs to a broader class: **verify agent-reported state with git; don't trust the report.**

## Isolation rules for parallel agents

- Each agent gets an explicit **owned-files** list and an explicit **do-not-touch** list.
- Two writers never hold the same file. If they must, that's sequencing, not parallelism.
- The brief names the working directory. An agent working in a dedicated worktree must never write
  to the main checkout — state this even when it seems obvious.
- No commits from subagents; the orchestrator commits after review (see `git-cadence.md`).

## Branch off the in-flight branch, not the trunk

Default is to branch off the trunk. Override it when the new work will **build on, inherit
patterns from, or re-touch code that an unmerged branch just changed**. In that case branch off
that branch's tip.

Typical triggers:

- Bundling small backlog cleanups while a multi-phase uplift stack is open — the cleanups should
  inherit the patterns that stack just canonicalised, not drift from an older trunk.
- New work that reworks the same read path or module an open fix branch is already changing.

Branching off the trunk in these cases guarantees a divergence you will pay for at merge time.

## Stacked PRs and the retarget gotcha

When stacking:

- Open the PR with **base = the branch you stacked on**, not the trunk.
- **Retarget** each PR's base down the stack as the branches beneath it land.

The gotcha: a PR merged after its base was **retargeted** does not reliably trigger the host's
automatic issue-closing. Issues named in `Closes …` can stay OPEN even after the work has shipped
and any tracker board shows it done. Reconcile periodically — sweep for completed work whose issues
are still open and close them by hand.

Related: keep `Closes` keywords in plain text. Wrapping them in bold or other markup can defeat the
auto-close parser entirely, compounding the same problem.
