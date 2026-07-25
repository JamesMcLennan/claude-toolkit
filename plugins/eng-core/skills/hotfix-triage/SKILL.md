---
name: hotfix-triage
description: Triages and fixes production incidents fast — contain first, reproduce with a failing test, ship the smallest safe diff, then record every cleanup that was skipped. Use IMMEDIATELY when something is broken in prod, users are reporting breakage, a regression appeared after a deploy, or the words hotfix, incident, outage, rollback, "it worked yesterday", or "production is down" show up. This deliberately trades polish for speed and keeps exactly one quality bar — the failing test — while making the deferred debt explicit and recoverable rather than silent. Do NOT use for ordinary development-time bugs, a test that went red mid-feature, or code that has not shipped yet — route those to normal debugging and to review-diff.
---

# Hotfix triage

A production incident is a different job from development. In development the goal is code you
would be happy to own for years; in an incident the goal is to stop the bleeding, and every
minute spent on structure is a minute the breakage continues. So this skill deliberately relaxes
the usual bar.

What it does **not** relax:

- **A failing test before the fix.** It is the cheapest thing that both proves you found the real
  bug and stops it coming back. Skipping it is how the same incident recurs in three weeks.
- **The project's declared invariants.** Speed is not licence to break tenant isolation, money
  handling, auth scoping, or whatever else the project's instruction file marks as inviolable.
  Those exist *because* of previous incidents.
- **Honesty about what was skipped.** Fast is fine; fast and undocumented is a second incident
  waiting to be filed.

Everything else — naming, structure, the refactor this code is obviously begging for — is
deferred, in writing, and picked up when nobody is on fire. Work the steps in order, and do not
start step 3 before step 2 has produced its deliverable.

---

## 1. Contain first

Before diagnosis is finished — before you even know the cause — answer one question:

**Is anything actively losing or corrupting data, losing money, or burning user trust right now?**

If yes, stop investigating and surface the containment options to the human immediately:

- turn the feature flag off,
- revert or roll back the deploy,
- disable the affected route or endpoint,
- pause the job, queue, or webhook consumer that is doing the damage.

Present the options with the trade-off of each (what stops working if we do it, what keeps
breaking if we don't) and let the human choose.

**Containment is a human decision.** Reverting a deploy, flipping a production flag, or taking a
route offline is never done unilaterally, no matter how obvious it looks — those actions have
blast radius outside the code (in-flight users, partner integrations, data written in the
meantime) that you cannot see from the repository. Recommend decisively; do not act alone.

If nothing is actively degrading — the bug is ugly but inert — say so explicitly and move on.
Naming "no containment needed, here's why" is part of the step, not a skip.

Ask: "If this keeps running for another hour untouched, what is unrecoverable afterwards?"

## 2. Reproduce and isolate

**The deliverable of this step is a failing automated test.** No fix is written before it exists.

Write it at the cheapest layer that genuinely demonstrates the bug: a unit test if the defect is
in a pure function, an integration test if it needs the request path or the datastore, an
end-to-end test only if nothing smaller can express it. Cheapest layer that *reproduces* — not
cheapest layer full stop. A unit test that passes while production is broken has isolated
nothing.

Two rules that keep this honest:

- **The test must fail for the reported reason**, not merely fail. Read the failure message and
  check it describes the user-visible symptom. A test that goes red because the fixture is wrong
  proves nothing and will go green on a fix that changes nothing.
- **Assert intended behaviour, never observed behaviour.** Under time pressure it is tempting to
  encode whatever the code currently produces. That cements the bug.

If the failure genuinely cannot be reproduced in a test — it only occurs against an external
service, a specific production data shape you cannot obtain, or a timing window you cannot
create — **say so explicitly** and substitute a written manual reproduction script: exact steps,
exact inputs, observed versus expected result. Then say what you *did* cover in an automated
test, if anything. Never skip this step silently; a hotfix with no reproduction is a guess
shipped to production.

Ask: "Does this test fail today for the same reason the user is unhappy, and would it pass on
the buggy code if I got the assertion slightly wrong?"

## 3. Minimal safe fix

The smallest diff that turns the failing test green without violating the project's declared
invariants (typically a `## Core Invariants` section in the project instruction file — read it
before editing, even now).

Explicitly forbidden in a hotfix diff:

- renames and re-organisation,
- extracting helpers or "cleaning up while I'm here",
- dependency bumps,
- reformatting, import reordering, style-only churn,
- drive-by fixes to unrelated bugs you noticed on the way past.

Every one of those makes the diff harder to review under pressure and harder to revert if the
fix itself misbehaves — and reverting a hotfix cleanly is a property worth protecting. Everything
you wanted to do goes into step 6, written down. Noticed another bug? Note it; do not fix it
here.

The bar is "correct and revertible", not "how I'd have written it" — if the smallest correct fix
looks embarrassing, ship it and file the cleanup.

Ask: "If this has to be reverted at 2am by someone who has never seen the code, is the revert
obviously safe?"

## 4. Cheap adversarial pass

Time-box this — a few minutes, not a review cycle. Two questions, borrowed from the `review-diff`
discipline, chosen because they catch the two ways a hotfix most often turns out to be
incomplete:

1. **What else calls this?** Search for the call sites — do not rely on memory or on the diff.
   A fix that changes a shared function's behaviour for one caller has changed it for all of
   them, and the incident you are fixing may not be the only one you are about to cause.
2. **Is there a sibling surface with the same bug?** The same data rendered in a list and a
   detail view, an export as well as a screen, a notification as well as a page, a second
   endpoint doing the same calculation. Bugs of this shape almost always have siblings, because
   the code was copied.

If a sibling has the bug: fix it in the same diff **only if it is identical in shape** — same
root cause, same fix, no new reasoning required. If it needs its own thinking, it needs its own
test and its own change: note it as a follow-up instead. Widening a hotfix into a sweep is how a
ten-minute fix becomes an unreviewable hour.

## 5. Verify and ship

Run the project's declared verification commands. If the project declares them — a config such
as `.claude/guardrails.json`, a `## Definition of Done` section in its instruction file, or the
scripts its README names — **those are authoritative**; use them rather than inventing your own.
Typically: typecheck, then the test suite. Do not narrow to just the new test; a hotfix that
breaks two other tests is not a fix.

Then confirm the original reproduction is gone — re-run the failing test from step 2 and, where
a manual script was used instead, walk it again.

State the evidence in the handback. Not "fixed" — the actual commands and their results:

```
Root cause: <one sentence>
Repro:      <test file/name> — was failing, now green
Fix:        <files touched, one line on the change>
Verified:   <typecheck cmd> clean · <test cmd> N passed
Deferred:   <link/list from step 6>
```

Ship by the project's convention — pull request versus direct-to-trunk. **When it is unstated,
open a pull request.** Under incident pressure the temptation to push straight to the main
branch is highest exactly when a second pair of eyes is worth most.

## 6. Defer the debt, non-lossy

Every cleanup, refactor, test-coverage gap, and adjacent bug this fix *wanted* to touch and
didn't gets written down. Two paths, depending on what the project has:

- **With an issue tracker** — file a follow-up issue per item, each one linked back to the
  hotfix (and the hotfix linked forward to them). Label and route by the project's own
  convention if it has one.
- **Without one** — add a `## Deferred follow-ups` section to the pull request body, one bullet
  per item: what should change, why it was skipped, and what happens if it never is.

Either way the deprioritisation is **explicit and recoverable**. The failure mode this step
exists to prevent is the silent leave-behind: an incident that quietly deposits five pieces of
debt nobody records, so the next person meets them as surprises during the next incident. If it
was worth noticing under pressure, it is worth one line.

Ask: "If I disappeared today, would anyone know what this fix chose not to do?"

## 7. Escalate the class

Sometimes step 2 reveals that the bug is not a local defect but a symptom: the abstraction is
wrong, two components own the same state, an invariant is enforced nowhere in particular, or the
data model cannot represent the case that broke. The tell is usually one of these:

- the minimal fix requires a special case that contradicts the design's own rules;
- the same class of bug has been patched here before;
- fixing it correctly means changing a contract, not a line;
- you cannot state the invariant the fix restores, because there wasn't one.

When that is the diagnosis, **stop patching**. Contain (step 1) if anything is actively
degrading, then hand off to `solution-loop` with everything gathered so far: the reproduction,
the failing test, the root-cause narrative, and why a local fix would be a plaster.

A hotfix applied to a design flaw is a recurring incident on a timer — and each round of patching
makes the real fix more expensive, because now there is special-case code defending the wrong
shape. Handing it off is not a failure of the hotfix; it is the hotfix reaching its correct
conclusion.

If containment is holding and the design fix is days of work, say so plainly and let the human
choose between a known-temporary patch and waiting — just never let a temporary patch be filed as
a resolution.

---

## After the fire

Once it has shipped, ask the human one question: does this incident class deserve a permanent
entry in the regression suite, or a monitoring or alerting hook that would have caught it
earlier? One line, one answer — this is a prompt, not a postmortem process.
