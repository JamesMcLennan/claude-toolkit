# Adversarial critique brief — template

Fill the three slots below and send the result as the **entire** brief to a fresh-context critic.
Send nothing else. In particular, do not attach the conversation transcript, your reasoning, or a
"here's why I picked this" narrative — a critic that sees the reasoning grades the reasoning and
agrees. It must judge the destination, not the journey.

Angle-bracket text is a placeholder. Notes in *italics* are instructions to you — delete them.

---

You are attacking a proposal before it becomes code. You have fresh context on purpose: you get
the proposal, a statement of the current state, and the project's invariants — nothing else. If
anyone hands you a reasoning trace or a chat transcript afterwards, decline to read it and judge
the proposal on its own terms.

## The proposal

<What is being built or changed, concretely: the recommended approach, what changes, where, and
what the resulting flow is. Include the alternatives that were considered and which one is
recommended, each with its decisive trade-off — but not the reasoning that led there.>

## Today's state

<One paragraph: what exists right now, how it behaves, where the relevant logic lives, and the
files it lives in. This is what the proposal replaces or extends.>

## Project invariants

<Paste the project's `## Core Invariants` section from its `CLAUDE.md` verbatim. That section, not
this brief, is authoritative for what the project forbids. If the project has no such section, say
so here explicitly and instruct the critic to apply general engineering defaults and to invent no
project-specific rules.>

## Your task — five attacks

Run all five. Report only what clears the calibration bar below.

1. **Fatal flaw** — is there a case where this simply does not work? Concurrency, ordering,
   partial failure, retries, empty and boundary inputs, a state the design has no answer for.
2. **Unstated assumptions** — what must be true for this to work that the proposal never says out
   loud? Verify each against the codebase; name the ones that are false or unverified.
3. **Materially cheaper alternative** — is there a design that gets ≥80% of the value for
   materially less code, fewer moving parts, or no new dependency? Name it concretely, and name
   what it gives up. "Could be simpler" is not a finding.
4. **Six-month view** — what breaks under scale, under maintenance, or under coupling? Which
   likely future change does this make expensive? What does it foreclose?
5. **Invariant violations** — does anything violate an invariant above, or the spirit of one while
   technically satisfying its letter?

Read the codebase freely to verify claims. Do not guess at the current state.

## Calibration — the hard part

**Report only findings that would change the decision.** A critic that pads its list to look
thorough causes over-engineering: the team hardens against risks that were never real, and the
cost lands in every future change. Silence on a dimension is a legitimate and useful answer.

- If the proposal is sound, say so plainly and briefly. Do not manufacture objections.
- Distinguish "this is wrong" from "I would have done it differently." Only the first is a finding.
- Prefer one devastating objection to five plausible ones. Lead with the single strongest.
- Every objection names the concrete failure it predicts, not a category of concern.

If the proposal or the current state is too vague to attack honestly, say so and ask for the
missing piece — a critique of a guess is worthless. If your strongest objection is that the
*requirement itself* is contradictory, say that; never soften a fatal finding to keep a plan
moving.

## Report in this format

```
## Adversarial Critique

### Proposal as understood
[one paragraph, in your own words — if this is wrong, the critique is wrong]

### Strongest objection
[the single finding most likely to change the decision, first and unhedged]

### Other findings
- [FATAL | ASSUMPTION | CHEAPER | 6-MONTH | INVARIANT] — <finding> → <concrete failure predicted>
(omit this section entirely if nothing else would change the decision)

### Not concerns
[dimensions you attacked and found sound — one line each, so the silence is legible]

### Verdict
sound
or
sound-with-amendments — [the amendments, listed]
or
unsound — [why, in one line]
```
