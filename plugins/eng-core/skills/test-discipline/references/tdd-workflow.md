# TDD workflow — strict red → green → ship

The operational loop behind `test-discipline`. Every feature follows this sequence; no skipped
steps. Read the parent `SKILL.md` for *why* each rule exists.

---

## 1. Write failing tests (red)

Before ANY implementation code:

- Read the spec / contract / requirement. If the expected behaviour is unclear, **clarify it now** —
  never guess an expected value and cement the guess.
- Write the tests at the project's declared location and layer. If no location is declared, mirror
  the nearest existing test files and say which you mirrored.
- Run them and confirm they **fail for the right reason**. A test that passes before the
  implementation exists isn't testing anything — rewrite it.

```
// A unit test states the input and the rule, and shows the derivation:
describe('computeDeduction', () => {
  it('caps the deduction at the available balance', () => {
    expect(computeDeduction(900, 200, 300)).toBe(500) // min(900, 200 + 300)
  })
})
```

## 2. Implement

Hand to the implementing engineer (or implement the plan they will execute). Keep it focused on
turning the red tests green — no over-engineering, no speculative abstraction.

## 3. Confirm green

Run the project's test command. All tests — new and existing — pass, with **no skips**. If
anything fails, apply **Test Failure Triage** below. Do not proceed past a red suite.

## 4. Coverage

Run the project's coverage command and enforce its declared threshold on the layers it applies to.
Below threshold means write more tests. **Never lower the gate**, and never add exclusions to make
a number go up.

## 5. Expensive suites — author, don't auto-run

If the project marks a suite expensive, author its specs for every new or changed user-facing
flow, then **recommend the exact command** rather than running it. State full / targeted / skip
and the reason. Authoring is never optional.

## 6. Final gate

Type-check and the full test suite green, then the project's mandatory review pass. A
security-focused pass is recommended before opening a change for merge.

---

## Test failure triage — do NOT auto-fix

A failing test after implementation means either the code is wrong or the test is wrong. **Never
assume**, and never weaken, loosen, skip, or delete a test to go green.

A failing test is **information**. Deciding whether the product or the test is wrong is a judgment
call, and it goes **up** — it is not a local patch.

Report, in this order:

- **What the test expects** — the assertion, and where the expected value came from.
- **What the implementation produces** — the actual result.
- **Which file / function changed.**

Then route:

- **Critical** (wrong money or quantity math, data loss, authorisation or tenancy breach) —
  **blocks**. Keep the failing test as the specification for the fix and route it to the owning
  implementer.
- **Non-critical** — keep the failing test as documentation, fix inline if trivially in scope, or
  file it per the project's issue convention.

Record the decision in the commit message, so the next reader knows the failure was reasoned
about rather than absorbed.

## Red flags — escalate

- A test edited to match new output without anyone confirming that output is correct.
- An expected value that cannot be derived from the rules without reading the implementation.
- Multiple tests failing across one area — that is a design change surfacing, not a bug fix.
- End-to-end failures after a pure refactor. Refactoring shouldn't change behaviour; either it
  wasn't a refactor, or the tests were coupled to structure.
- Assertions weakened (exact → contains, strict → loose matcher), timeouts raised without a named
  cause, or tests deleted rather than fixed.
- A sleep or fixed wait added to stabilise a flake — that is an unfixed race, in the test or the
  product.

## Done when

- All tests pass — no skips, no `.only`, no quarantined specs.
- Coverage meets the project's declared threshold on the layers it applies to.
- Every new or changed user-facing flow has an authored end-to-end spec (run per policy).
- Every surprising value was raised and settled before it was asserted.
- Intended-but-non-obvious behaviour is pinned by a regression test on the invariant.
- The mandatory review pass is clean.
