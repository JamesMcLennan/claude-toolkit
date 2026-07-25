---
name: test-discipline
description: How to write tests that lock in intended behaviour instead of snapshotting current output — the prime directive, the stop-and-ask rule for surprising values, red→green→refactor, test-layer selection, the anti-flakiness playbook for browser/end-to-end suites, and the author-always/run-on-approval policy for expensive suites. Use when writing or reviewing ANY test, when a test produces a value that was not predicted from the rules, when deciding which layer (unit / integration / end-to-end) a change deserves, when a suite is flaky or intermittently red, when tempted to paste an actual result in as the expected one, and when planning testing across a multi-phase piece of work. This is the discipline a test-authoring agent executes and a reviewer checks tests against.
---

# Test discipline

A test is a claim about what the system is *supposed* to do. It is not a snapshot of what the
system currently happens to emit. Those two things come apart constantly, and the entire value of
the suite lives in the difference.

Everything below follows from that one idea.

---

## 1. The Prime Directive — assert intended behaviour, never "whatever makes it pass"

- **Never reverse-engineer an expected value from a failing run and paste it in to go green.** A
  failing test means *either* the code is wrong *or* the expectation is wrong. Until someone
  decides which, you do not know — and pasting the actual value in decides it silently, in favour
  of the code, forever.
- **Derive every expected value from first principles** — the requirement, the formula, the
  contract, the fixture data, the business rule — and write the derivation down (a comment, or a
  single shared constants module) *before* running anything. A reader should be able to check the
  arithmetic without launching the application.
- If the output contradicts your derivation, **stop**. Do not bend the test to the code, and do
  not bend the code to the test, until a human has said which one is right.
- **Never weaken, delete, skip, loosen a matcher, or relax a timeout to go green.** Each of those
  is the Prime Directive being violated in a way that looks like maintenance.

A passing test over wrong behaviour is worse than no test at all. It cements the defect, and it
makes every later change look safe against it. A green suite is a statement about *consistency*,
not about correctness.

## 2. When the value is surprising → STOP and ask

A surprising value is a **bug report, not a fixture to match**. If a figure is counter-intuitive,
mislabelled, or you cannot confidently derive what it *should* be from the stated rules, do not
guess and do not encode the current output as correct. Surface it:

1. State what the code produces and what the rules led you to expect.
2. Ask the human: *"Is this behaviour correct?"*
3. If it is a real defect, get it filed (per the project's issue convention) and let the human
   decide the fix **before** you write any assertion that bakes in the questionable number.

Do this *while scoping* the tests, not after — actively hunt for discrepancies: a value shown in
the UI but never persisted, a field that is always zero, a display gated on data the write path
never writes, a total that double-counts, a percentage above 100%, a figure that includes pending
rows where its sibling excludes them.

Corollary, stated plainly because it is the rule most often broken under deadline: **never write a
test that passes on behaviour you suspect is wrong.** A test that encodes a bug launders it into a
specification. The next engineer will read it as intent.

## 3. Pin intended-but-non-obvious behaviour

When the human confirms the surprise is *intended* — especially a deliberate tradeoff — don't stop
at "ok, not a bug." **Add a regression test that pins the invariant**, so a future "fix" that
contradicts the intent fails loudly instead of shipping silently. A documented-but-untested
tradeoff is precisely the thing that regresses.

- Assert the **intended invariant**, not incidental derived values that the same decision declared
  non-authoritative.
- Reference the decision (issue, ADR, discussion) in the test comment, so the test and the
  documentation reinforce each other and the next reader knows the omission is deliberate.
- Asking decides *whether* it is intended; pinning makes the answer durable.

## 4. Red → green → refactor

1. **Red** — write the tests expressing intended behaviour. Run them and confirm they fail **for
   the right reason**. A test that passes before the implementation exists is testing nothing —
   rewrite it.
2. **Green** — implement the minimum that satisfies the *intended* behaviour. Not the minimum that
   satisfies the test literally, if that would mean encoding a defect.
3. **Refactor** — clean up with the test as the safety net.

The full sequence, the failure-triage protocol, and the done-when checklist live in
`references/tdd-workflow.md`. Load it when you are running the loop rather than just consulting
the philosophy.

## 5. Test as you go — never end-loaded

On multi-phase work, write the tests **as each phase is built**, covering happy path, failure
path, and edge cases at whichever layers that phase's risk warrants. Do **not** defer testing to a
final "write all the tests" phase.

Why: gaps that aren't covered now don't get covered at the end. End-loading bakes in the gaps,
throws away the design pressure of writing the test first, and — for data migrations especially —
means running the risky change with no safety net.

- Write test-first where practical. Do **not** pre-write future phases' tests against interfaces
  that don't exist yet; that just churns.
- Keep a **living bug-class / edge-case matrix** on the tracking item for any long effort, so
  uncovered cells are explicit rather than silent. Each phase ticks off what it can now assert.
- Lean on the project's completion gates (type-check, unit suite, coverage threshold, mandatory
  review) so no phase merges under-tested.

## 6. Which layer does this change deserve?

Pick the cheapest layer that can actually falsify the claim. A test at the wrong layer is either
slow and flaky (too high) or vacuously green (too low).

**Unit** — pure logic: a calculation, a parser, a state reducer, a validation rule, a formatter.
One behaviour per test. Names that state the input and the rule, not the function name twice.
Cover the edges: zero, negative, empty, maximum, rounding boundaries, division by zero, off-by-one.
No real network, filesystem, clock, or datastore — where the project routes third-party SDKs
through wrapper modules, mock the *wrapper*, not the SDK. Meet the project's declared coverage
threshold; if you're under it, write more tests — **never lower the gate**.

**Integration** — the seams: a request handler end-to-end against a test datastore, a job that
reads and writes, a module boundary with real serialisation. Use the project's dedicated test
datastore, never a development or production one. Always test **authorisation and tenancy
isolation** explicitly: identity resolved from the session/token and never from the request body,
and another tenant's identifier rejected rather than served. Clean up created rows after each test.

**End-to-end** — user-visible flows across the whole stack, in a real client. Reserve it for
flows, not for logic that a unit test could pin. Every new or changed user-facing flow gets one
authored spec; see §7 and §8.

**Component / UI** (where the project has this layer) — rendering and interaction in an isolated
harness. Two recurring traps: content that mounts **asynchronously** through a portal or overlay
needs an *awaited* find query for the first lookup (a synchronous get is a race that flakes); and
never hold a component in a pending state with a real timer — resolve a deferred promise by hand,
because real timers are load-sensitive under parallel workers.

**Deterministic vs projected values.** Some expected figures are simple functions of the fixture
(assert them **exactly**). Others come out of a projection, estimator, or rolling computation —
for those, assert **presence and format only**, unless the inputs driving the projection are
themselves pinned by the fixture. Encoding a projected figure exactly makes the test brittle *and*
re-implements the engine inside the test. Document which figures are exact and which are
presence-only, so a later session doesn't tighten a presence check into a brittle exact one.

## 7. The anti-flakiness playbook

**A flaky test is a bug.** It is either a defective test or a genuine race in the product; both
need fixing, neither needs a sleep. These rules are framework-agnostic; the parenthetical examples
are drawn from browser-automation suites and are *examples only*.

1. **No hard waits. Ever.** No fixed sleeps, no "wait until the network goes quiet", no timing
   guesses. Use assertions that **auto-retry** until a condition holds (e.g. an "is visible" or
   "has text" assertion in a browser suite). For a genuinely slow operation, **raise that one
   assertion's timeout** with a comment naming the cause — never sleep. Enforce this with a lint
   rule if the project can: a mechanical guard beats a convention everyone agrees with.
2. **Worker-safe, disposable data, restored after each test.** Read-only specs read a shared
   fixture and never mutate it. Mutating specs create their **own uniquely-marked** rows and
   **restore them in teardown**, so the shared fixture stays pristine and data doesn't accumulate.
   When the suite runs in parallel, every query a spec issues must be **scoped to that worker's
   own data** unless it filters by a globally unique identifier — a query keyed on a shared
   constant (a marker comment, a name) reaches sibling workers' rows and flakes intermittently
   under load, which is the hardest failure of all to reproduce.
3. **Separate the write from the render.** After a mutation, first assert the data was
   **persisted** (a retrying poll against the datastore, correctly scoped), *then* assert it
   **rendered**. A failure then localises to write-versus-refresh instead of surfacing as a vague
   timeout. Where the refresh is an in-place revalidation that can lose a contention race, wrap
   the visibility check in a retrying block with a reload fallback — the data is already
   persisted, so you are asserting "it is in the record", not "the live refresh won the race".
4. **Locator precedence** — in order, and never skip up the list for convenience:
   1. a **stable test identifier** deliberately added for testing;
   2. an **accessible role plus name/label** (this is also an accessibility check for free);
   3. **visible text**, when it is unambiguous;
   4. **structural position or styling** — last resort, and a smell. Never assert on a class name
      or a DOM index if anything above is available.
   Add a test identifier *additively* when text is ambiguous. **Scope every locator**: responsive
   layouts commonly render two variants of the same content (one hidden), overlay libraries keep
   closing elements mounted through their exit animation, and third-party libraries mount their
   own live regions — so an unscoped query resolves to more elements than you expect and fails
   strictly. Refine the locator through a container; do not filter by visibility.
5. **Never depend on deferred or animated focus.** If a control auto-focuses on a timer or after
   an animation, that is an **application race**. Target the field by its own stable locator, and
   if the race is real, **fix the component** — route it to the owning implementer. A wait in the
   test papers over a bug the user will also hit.
6. **Assert state-specific renders.** A control that is always in the DOM and merely styled
   invisible proves nothing when found. Assert on something that exists *only* in the state under
   test.
7. **Treat history and URL contracts as contracts.** If selection replaces rather than pushes
   history, a same-page "go back" can never restore a prior selection — a test asserting otherwise
   is asserting a contract the product never had. Delete it rather than making it pass.

## 8. Expensive suites — author always, run only on approval

If the project marks a suite as expensive (a config flag, a note in its instruction file, a cost
warning in its scripts), then:

- **AUTHOR the tests always.** "We don't auto-run this suite" is a reason not to *run* it, never a
  reason not to *write* it. A change shipping a new user-facing flow with no authored spec is
  incomplete.
- **RUN it only on explicit human approval.** Recommend the exact command instead, with a one-line
  rationale.
- **Never skip silently.** After authoring, judge the blast radius and state which of three you
  recommend, and why: **full** (cross-cutting or structural change, shared layout or primitive,
  many specs touched, low confidence), **targeted** (change localised to one known flow — give the
  scoped command or spec path), or **skip** (no user-facing surface, or a change you're confident
  carries no regression — name the reason).

## 9. Before you commit a test

- [ ] Every expected value is derived from the rules or the fixture, with the derivation written
      down — and none of it was copied from a failing run to go green.
- [ ] Anything surprising was raised with the human (and filed, if a defect) *before* it was
      asserted.
- [ ] Behaviour confirmed intended-but-non-obvious is pinned by a regression test on the
      invariant, with a reference to the decision.
- [ ] Formatting and units come from the application's own helpers, never hand-typed strings.
- [ ] Exact-versus-presence assertions match the deterministic/projected boundary.
- [ ] The layer is the cheapest one that can falsify the claim.
- [ ] No matcher was loosened, no test skipped, no timeout relaxed to achieve green.
- [ ] End-to-end: no hard waits; mutations split write from render and restore their disposable
      rows in teardown; locators follow the precedence order and are scoped against duplicates;
      nothing relies on deferred focus or animation timing.
- [ ] For an expensive suite: the command and the full/targeted/skip recommendation were stated,
      not silently executed or silently dropped.

## Related

- **`review-diff`** — reviewers check a diff's tests against this discipline; its "tests that pass
  on wrong behaviour" bug class is §1–§2 seen from the reviewing side.
- **`hotfix-triage`** — its failing-repro-test-first rule is this discipline applied under fire:
  even in an incident, the test comes before the fix and encodes intent, not observed output.
- **`test-engineer` agent archetype** — the agent that executes this skill; its brief is the
  operational shape of these rules.
