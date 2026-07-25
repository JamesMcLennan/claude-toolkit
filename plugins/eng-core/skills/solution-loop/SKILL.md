---
name: solution-loop
description: Converges on WHICH approach to take, by looping investigate → propose → adversarial critique → user checkpoint until the user adopts one. Use whenever the technical direction is open or contested and the user says "how should we approach this", "how should we architect X", "come up with a solution", "what are our options", "which way should we go", or "design a solution and pressure-test it" — and any time two directions are being argued and nobody has decided. This is the WHICH-approach skill; `plan-feature` is the sibling that decomposes the CHOSEN approach into phases, and this hands off to it on adoption. Do NOT use when the user wants an answer or an explanation rather than a decision, when the approach is already decided, or for a trivial change with one obvious implementation.
---

# Solution Loop

Converge on **which** approach to take. Investigate, propose, have a fresh-context critic attack
the proposal, fold in what survives, then **ask the user** whether to adopt or iterate. Repeat,
bounded.

**Boundary:** this skill decides *which* approach. `plan-feature` decomposes an *already chosen*
approach into phases. Do not start phasing inside this loop — a phase plan built before the
direction is settled is thrown away on the first iteration.

**If the user wants an answer or an explanation, not a decision, don't run the loop — answer
them.** The loop costs several turns and one or more subagent spawns. It earns that when a wrong
direction would be expensive to unwind; it wastes it when someone just asked how something works.

The loop's whole value is the separation of roles. The same context that produced a proposal is
the worst judge of it — it already believes the reasoning. So the proposer proposes, a critic with
no access to that reasoning attacks, and the human adjudicates the result. Collapse any of the
three into the others and you get confident agreement instead of a decision.

---

## 1. Investigate — bounded

Read before proposing. Produce a **one-paragraph statement of today's state**: what exists now,
how it behaves, where the relevant logic lives. Name the files you read. A proposal that can't
state today's behaviour is a guess, and it will be critiqued as one.

Bound the reading. If the surface plausibly exceeds ~5 files, **delegate reconnaissance to a cheap
explorer subagent** — ask it for the map (which files own what, which call sites exist, what the
current flow is), not for an opinion. Reading twenty files inline burns the context you need for
the actual judgment, and reconnaissance is exactly the pre-derived work a cheaper tier does well.

Stop investigating when you can write the today-paragraph without hedging. More reading past that
point is procrastination, not diligence.

## 2. Propose

**One recommendation. At most two genuinely-close alternatives. Hard cap of three total.**

For each, name **the single decisive trade-off** — the one thing that makes it win or lose. Not a
pros-and-cons table; the deciding factor.

- If an alternative isn't genuinely close, don't list it. Padding the option list transfers the
  decision back to the user, which is the opposite of the job.
- If there is genuinely only one viable approach, say so and present one. A forced second option
  is a strawman, and a critic will spend its attention demolishing something nobody wanted.
- Recommend. "Here are three options, what do you think" is an abdication — the user is deciding
  whether to accept *your* judgment, and they need one to accept.

State the proposal concretely enough to be attacked: what changes, where, and what the new flow
is. Vagueness survives critique by being unfalsifiable, which is a failure, not a win.

## 3. Adversarial critique — fresh context

Spawn a critic with **fresh context**. If this plugin's `adversarial-critic` agent archetype is
available, use it; otherwise spawn any general subagent and hand it the critic brief.

The critic receives **only three things**:

1. The proposal (all options, and which you recommend).
2. The today-statement from step 1.
3. The project's `## Core Invariants` from its `CLAUDE.md` — or a note that the project has none.

It must **not** receive your reasoning trace, the conversation transcript, or a "here's why I
chose this" narrative. Anchoring on how you got there is the exact failure this step exists to
prevent — a critic shown the reasoning grades the reasoning instead of the destination, and
almost always agrees.

Load `references/critique-brief.md` and fill its slots. It carries the attack surface (fatal
flaws, unstated assumptions, a materially cheaper alternative, what breaks in six months,
invariant violations) and the calibration rule that keeps the critique honest: **report only
findings that would change the decision.** A critic that pads its list to look thorough causes
over-engineering — the team hardens against risks that were never real and pays for it in every
future change.

Run the critic once per cycle, always fresh. Re-using the previous critic's context re-imports the
anchoring you just paid to avoid.

## 4. Adjudicate

You own the verdict on each finding — the critic advises, it does not decide.

For every finding, do one of three things and say which:

- **Accept** — amend the proposal. State what changed.
- **Reject** — say why in one line. "Predicts a failure that can't occur because X" beats "I
  disagree".
- **Defer** — real but out of scope for this decision; it becomes a tracked item at handoff.

Keep a running **rejected-alternatives record**: each option or amendment you discarded and the
concrete reason. This is not bookkeeping — it feeds the plan's "rejected alternatives" section
later, and without it the first reviewer who has an idea you already discarded re-litigates it
from scratch.

If the critic's strongest objection is that the *requirement itself* is contradictory, stop the
loop and take that to the user directly. Never soften a fatal finding to keep the loop moving.

## 5. Checkpoint — the user decides

Present, in this order:

1. **The proposal** as it now stands (post-amendment), in plain language.
2. **What survived critique** — the findings you accepted and rejected, one line each.
3. **What changed** as a result.

Then ask the user, as a structured question with these four choices:

- **Adopt** — this is the direction; go to handoff.
- **Iterate** — with a steer. Capture the steer verbatim; it is the most valuable input in the
  whole loop, because it encodes a constraint you didn't know about.
- **Different direction** — the framing is wrong; restart at step 1 with their reframing. This
  resets the cycle count.
- **Stop, just explain** — they wanted understanding, not a decision. Drop the loop and answer.

**Never loop past a checkpoint without the user's answer.** Iterating on your own judgment of
your own proposal is the failure mode the whole design exists to prevent, and it burns budget
converging on something the user may not want at all.

## 6. Loop — bounded at 3 cycles

Return to step 2 (or step 1 if the steer invalidates the today-statement) and run again.

**Every cycle after the first opens with a changelog of ≤5 lines**: what changed versus the
previous cycle, and why. Without it the user cannot tell iteration from churn, and re-reads the
whole proposal every time.

**Hard bound: three cycles.** At the bound, stop iterating and deliver:

- The strongest proposal you have.
- **The residual disagreement, named explicitly** — what the critic still objects to, or what you
  and the user still see differently, stated plainly rather than smoothed over.

Three failed cycles means the disagreement is about goals or constraints, not design, and no
further design iteration will resolve it. Say that out loud. Do not silently keep going.

## 7. Handoff

On **Adopt**:

1. **Invoke `plan-feature`** with the adopted approach — that's where phasing, gates, and
   sequencing happen.
2. **Bank the decision record**: the adopted approach, the today-statement, the surviving
   critique, and the **rejected alternatives with reasons**. If `plan-feature` writes a banked
   plan file, this record belongs in it; otherwise state it in the pull request description.
3. **Carry the deferrals** — anything adjudicated as "defer" is handed to the plan as explicit
   out-of-scope, with its reason.

Optional integration: if the project has an issue-tracking convention, offer to file the adopted
approach as an epic or ticket, with the rejected alternatives in the body.

---

## Working alone

This loop needs no infrastructure — no board, no scripts, no particular model. The critic is any
fresh subagent; the invariants are whatever the project's `CLAUDE.md` says, or general
engineering defaults if it says nothing; the decision record is a paragraph in a pull request if
there is nowhere better to put it. If subagents aren't available at all, run the critique yourself
in a deliberately separate pass — re-read the proposal cold, attack it against the brief in
`references/critique-brief.md`, and be explicit that the critique is self-administered and
therefore weaker.

## Failure modes to watch for

- **Agreeable critic** — a critique that returns "looks good" every cycle is either seeing your
  reasoning or being asked too politely. Check what you actually sent it.
- **Option inflation** — five options means you haven't decided. Cut to the ones you'd defend.
- **Silent iteration** — changing the proposal between cycles without a changelog. The user loses
  the thread and rubber-stamps.
- **Phasing too early** — a phase breakdown inside cycle 1 signals you've mistaken this for
  `plan-feature`. Direction first.
- **Loop as procrastination** — if cycle 2 changes nothing material, the design is settled and
  you're avoiding the checkpoint. Go to the checkpoint.
