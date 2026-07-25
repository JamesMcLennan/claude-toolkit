# Tiering calibration

The matrix in the skill body says which tier does what. This is how to *decide* when the answer
isn't obvious, and why the decision is worth making deliberately every time.

## The premise: top-tier capacity is a budget

Frontier-tier availability is capped, metered, or both. Treat it as a scarce budget spent on
judgment, not on typing. Every token spent authoring something a cheaper tier could have authored
from a complete spec is a token unavailable for the one ambiguous decision that actually needed
the strongest reasoning. This is the same instinct that defaults to the free, deterministic path
before a paid dependency: reach for the cheapest thing that provably does the job, and put the
expensive thing behind a decision you can defend.

## Three work classes

Classify the work first; the tier falls out of the class.

**1. Judgment — orchestrator keeps it.**
Decomposition, adjudicating conflicting findings, severity and design calls, resolving ambiguity,
deciding what NOT to build, and the final read of every handback. Also: any judgment *about*
delegated output — reading a captured screenshot and deciding whether it meets the bar is review,
not mechanics, and stays with the orchestrator even though the capture itself was delegated.

**2. Authoring with local decisions — Mid tier.**
The shape is specified but the writer still makes real choices inside it: naming, decomposition
within a file, error handling, which existing pattern to mirror, how to structure a doc rewrite
that needs synthesis. A Mid-tier agent can carry these; a Junior tier will produce something that
compiles and is subtly wrong in shape.

**3. Pre-derived mechanical — Junior tier.**
Everything is decided before the agent starts. The calibration signal, in three parts:

- the numbers, assertions, or replacements are **pre-derived** in the brief;
- the template or exemplar file is **named**;
- success is **machine-checkable** (the suite goes green, the typecheck is clean, the grep returns
  zero hits).

When all three hold, use the cheapest tier. Real calibration point: a plan once named the Mid tier
for a test whose fixture math was fully banked in the plan; pushed down to the Junior tier, it
delivered clean on the first attempt — and volunteered extra intermediate assertions beyond the
spec. Reserve the Mid tier for authoring that still requires local design decisions.

If a task straddles classes, split it rather than upgrading the whole thing: derive the numbers
yourself (class 1), then hand the authoring down (class 3).

## Plans must name their tiering up front

A plan that leaves implementation implicitly with the orchestrator is an incomplete plan. Before
approval, every plan states its execution model:

- which agent (or tier) owns which files,
- what the orchestrator retains — typically briefs, handback adjudication, and commits,
- where the sequencing boundaries are.

If a reviewer has to ask "who's actually writing this?", the plan isn't finished. Naming the
tiering up front also makes the cost of the plan visible before it's approved, which is when it
can still be changed.

## Verification legwork is delegable too

The rule is not "delegate the feature, keep the verification". Verification-phase work splits the
same way:

- **Delegate:** triage and fix rounds on a red suite, evidence capture, screenshot and matrix
  assembly, drafting the PR body or a verification comment, coverage sweeps, inventories of what
  changed.
- **Keep:** the read of that evidence, the corrective feedback to the agent, and the accept/reject
  call on the deliverable.

The posture is: brief → review the deliverable → give corrective feedback → adjudicate. Execute
directly only where an agent spawn costs more than the action — a single tracker command, a branch
creation, kicking off a gate — or where the harness genuinely refuses to let a subagent do it.

## Failure signature to watch for

If a delegated task comes back needing substantial rework, diagnose the brief before diagnosing
the tier. Under-specified briefs fail at every tier; the cheapest tier just fails more visibly.
Upgrade the tier only after confirming the brief actually contained everything the reader needed
(see the brief-writing standard in the skill body).
