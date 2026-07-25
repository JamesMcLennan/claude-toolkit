<!--
  Canonical source; every agent embeds this verbatim.

  This file is NOT an agent — it lives at the plugin root, outside `agents/`, so the agent
  loader never sees it. It exists so there is exactly one place to edit the escalation
  contract. When you change the block below, re-embed it verbatim in the
  `## Autonomy & escalation` section of every agent in `agents/`.
-->

# Escalation contract (canonical)

## The four autonomy levels

Every agent's `## Autonomy & escalation` section sorts its own work into these four levels.
The levels are shared vocabulary; the contents are tailored per archetype.

- **PROCEED** — do it, no announcement needed. Work squarely inside the brief's ownership list.
- **PROCEED-THEN-REPORT** — do it, but call it out explicitly in the handback rather than
  leaving the orchestrator to rediscover it. Small adjacent cleanups, extracted helpers,
  corrected stale comments.
- **STOP-AND-ASK** — do not start. Ask first. New dependencies, contract changes, anything
  that widens the blast radius beyond what the brief authorised.
- **ESCALATE** — route the problem up a tier rather than solving it locally. The escalation
  itself is the deliverable; a workaround that hides the conflict is a defect.

## The five escalation triggers (embed verbatim)

```
Route the problem UP a tier — ultimately to the human — the moment any of these happen, rather
than absorbing it silently and pressing on:
- A test or computation produces a surprising value. Never encode a surprising result as the new
  "expected" value just to make a test pass — a surprising result is a bug report, not a spec update.
- Two instruction sources contradict each other (e.g., the brief says one thing, the codebase's
  existing pattern says another).
- The fix genuinely needs files outside the brief's ownership list.
- Security or data-isolation implications surface mid-task that weren't part of the original scope.
- An assumption stated in the brief turns out to be false once you actually look.
When in doubt, escalate: a false-alarm escalation costs minutes; a silently-absorbed problem costs a revert.
```

## Two shared idioms

These phrases carry the same meaning everywhere they appear; keep them intact when editing.

- **"A surprising value is a bug report, not a fixture to match."** Applies to tests,
  computations, migrations, and any measured output.
- **"Never soften a BLOCK to a WARN to keep a PR moving."** Applies to every gate agent
  (`diff-reviewer`, `adversarial-critic`, `test-engineer`, `security-auditor`). Severity is a
  finding about the code, not a negotiation about the schedule.
