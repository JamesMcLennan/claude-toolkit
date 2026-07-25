---
name: refactor
description: Run a disciplined refactor — characterisation-test gate, grep-enumerated sweep, delegated mechanical execution, verification that covers code AND the instruction stack.
disable-model-invocation: true
argument-hint: "[what to refactor]"
---

# Refactor

A refactor is the one kind of change where you already know the answer before you start — the
target shape is decided, and the whole job is getting there without breaking anything. That
makes it the easiest change to do carelessly. Nothing visibly breaks while a sweep is half
finished; the missed call site, the stale doc, the signature that quietly changed meaning all
sit there passing CI until someone trips over them weeks later.

This workflow exists to make that failure mode impossible rather than unlikely. Run it in
order. Each step produces something the next step checks against.

## Is this actually a refactor?

Three lines of litmus before anything else:

- If **behaviour changes**, it is a feature (or a fix). Plan it — see `plan-feature`.
- If the **structure is unknown until you look**, it is an investigation. Go read first; you
  cannot enumerate a sweep you cannot describe.
- A refactor is **known target shape + preserved behaviour**. Both halves, or it is one of the
  other two.

Misclassifying here is expensive, because the steps below assume a mechanical sweep is possible.
If you cannot write down the old→new mapping in a table, you are not refactoring yet.

`instruction-audit` is the periodic companion to this skill: it finds the stale references that
refactors leave behind when step 5c was skipped, in this project and in every project.

## 1. State the invariant

Write one sentence, before touching anything, saying what must hold when this is done. Almost
always:

> Observable behaviour is identical.

Or, when there is a sanctioned exception, name it explicitly:

> Observable behaviour is identical **except** that the exported helper is now async.

That sentence is the specification for everything downstream. The characterisation test verifies
it, the diff review is read against it, and the commit message states it. If you cannot write
the sentence, you do not yet know what you are preserving — which means you cannot tell a
successful refactor from a silent regression.

## 2. Characterisation gate — non-negotiable

Confirm a test exists that **fails if the refactor breaks the behaviour being preserved**. Not
"there are tests in this area" — a specific test that exercises the specific behaviour named in
your invariant.

If no such test exists, write it **first** (or delegate it to a test-authoring agent), and watch
it **pass on the current, unrefactored code**. A characterisation test that has never been seen
green on the old code proves nothing: you have no evidence it was testing the old behaviour
rather than your new assumptions about it.

A refactor without a characterisation test is a rewrite with extra confidence.

Two things to get right while writing it:

- Assert **intended** behaviour, not whatever the code happens to emit. If a value surprises
  you, stop — see step 4. Encoding a surprising value freezes a bug into the test suite and
  makes the refactor look successful for exactly the wrong reason.
- Test at the boundary you are preserving, not the internals you are about to move. Tests bound
  to internal structure fail on every refactor and therefore verify nothing about behaviour.

Do not proceed until this gate is green.

## 3. Plan the sweep

Enumerate every affected site **by grep, never from memory**. This is the step people skip, and
it is the step that decides whether the refactor succeeds.

Requesters routinely underestimate reach by an order of magnitude. One rename described as
"about four call sites" turned out to hold 56 occurrences across ten files — imports, re-exports,
a test fixture, a doc example, and a config comment among them. Your own recollection of a
codebase is subject to the same error, and a model's recollection more so.

Search **wider than the symbol**: the identifier itself, plausible casings (camel, snake, kebab,
Pascal, SCREAMING), string literals, keys in config and fixtures, file and directory names, and
partial matches where the name is a prefix or suffix of something longer.

The output of this step is a **mechanical checklist** a cold reader could execute unassisted:

1. **Exact old→new mappings** as a table — every symbol, path, and string, spelled out.
2. **The full file list**, from the grep, with occurrence counts per file.
3. **Ordering constraints**, if any (e.g. definition before consumers; one file that must land
   in the same commit as another to keep the build green).
4. **Explicit non-targets** — matches the grep found that must NOT change, and why. Unlisted
   exceptions get "fixed" by whoever executes the sweep.

This step is judgment-tier work. The orchestrator or a senior-tier agent produces the checklist;
see `delegate-work` for the tiering discipline. Handing "rename X to Y" straight to a cheap tier
without this artefact is how sweeps go wrong — the tier is not the problem, the missing brief is.

## 4. Execute the sweep

Mechanical execution goes to the **cheapest capable tier**. The brief carries the mapping table
and the file list verbatim, so the executor never has to infer anything. Parallelise **only
across disjoint file sets** — two agents editing one file will clobber each other, and the loser
is silent.

There are **no judgment calls in this step**. Anything surprising routes **up**, not sideways:

- a call site whose shape does not fit the mapping,
- a match that looks like it might be a different symbol with the same name,
- a test that fails in a way the mapping does not explain,
- a value that is not what the mapping predicts.

**A surprising value is a bug report, not a fixture to match.** The single most damaging thing a
mechanical executor can do is make an unexpected result go away by adjusting the expectation.
Say so in the brief in those words.

The executor's report should state occurrences changed per file, so it can be diffed against the
counts from step 3. A file that came back with fewer changes than the grep found is the first
place to look for a missed site.

## 5. Verify — code AND instructions

Three parts. All three, every time.

**(a) Mechanical gates.** Typecheck and run the test suite — the characterisation test above all.
Green here means "nothing detected", not "nothing broken"; it is necessary, not sufficient.

**(b) Read-only diff review**, asking one question the other gates cannot answer:

> What should have changed but didn't?

Every automated gate is built to catch things that changed wrongly. The dominant refactor failure
is the **missed site** — the file that still compiles because the old name still exists somewhere,
the string literal no compiler checks, the dynamically constructed key. Re-run the step 3 grep on
the post-sweep tree: the old identifier should return zero hits, or only hits on your explicit
non-target list. Anything else is unfinished work.

**(c) Grep the instruction stack.** A rename that stops at the code boundary teaches every future
session the old world. Sweep, for residual old identifiers:

- project instruction files at every level (root and nested),
- `.claude/skills/**` and `.claude/agents/*`,
- README, `docs/`, architecture notes, style guides,
- config files and their comments, scripts, CI workflows,
- issue and PR templates.

Instruction text is not documentation-in-the-nice-to-have sense — it is executable input to the
next model that reads it, and it has no compiler. Fixing it is part of the refactor, in the same
change, not a follow-up. This is what makes code-level and instruction-level refactoring one
workflow rather than two that drift apart.

## 6. Commit discipline

The mechanical sweep lands in **its own commit(s)**, strictly separate from any behaviour change.
A reviewer must be able to read the sweep commit knowing that if it is mechanical, it is correct
by construction — that property is destroyed the moment one real change hides inside 200 renamed
lines.

If the refactor revealed a genuine improvement — a clearer signature, a dead branch, a bug — that
is a **follow-up, not a rider**. Note it, finish the sweep, then do it as its own change against
its own tests.

One phase, one commit. Push at the end of the phase, not per commit. Say in the commit message
what the invariant was and that it held.

## 7. Scope guard

If mid-sweep the work starts wanting **design decisions**, stop. Signals:

- a signature that should not be mechanically mapped — arguments want reordering, or a parameter
  no longer makes sense;
- an abstraction that resists the move — the new home needs something the old one never exposed;
- two call sites that "obviously" want to behave differently after the rename;
- the invariant sentence from step 1 no longer describes what you are doing.

Any of these means this is no longer a refactor. Do not resolve it inside the sweep — a design
decision made mid-sweep is made with the least context and the most momentum, and it lands
invisibly inside a diff a reviewer has been told is mechanical.

Route it: to `solution-loop` if the direction itself is now open, to `plan-feature` if the
direction is clear but needs decomposing, or back to the user with **the specific
decision needed** — the two options and what each costs — not a general report that it "got
complicated". Then resume the mechanical remainder separately, if there still is one.
