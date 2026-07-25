# Banked plan file — template

Copy the skeleton below into a plan file in the repo (a `plans/` or `docs/plans/` directory,
named `<ticket-id>-<slug>.md`), then fill it. Keep the section order: a reader decides whether
to trust the plan from the header and the corrections list, before they reach the execution
steps.

Angle-bracket text is a placeholder. Notes in *italics* are instructions — delete them.

---

# `<ticket-id>` — `<one-line statement of the change>`: banked spec (re-verified `<YYYY-MM-DD>`)

Ticket: `<url>` (`<state>`, `<board column or milestone, if any>`)
Verdict: **`<still valid | valid with corrections | superseded | close it>`** — `<one or two
sentences on why>`. Branch off `<base branch>` (`<why that base is safe — e.g. the other open
branch touches none of these files>`).

*The verdict line is the whole point of the header. A reader who stops here should know whether
the ticket is worth executing as written.*

## What's changed since the ticket was written

*Numbered corrections only — things that are now different from what the ticket claims. Each one
carries how you verified it and when, so the next reader can tell checked facts from inherited
ones. If nothing has changed, say "nothing — verified `<date>`" and move on.*

1. **`<Claim in the ticket that is now wrong or already done>`** — `<what is actually true
   today>`. *Verified: `<method — grep for X across the repo / read `<file>` / ran `<command>` /
   confirmed with `<person>` >`, `<YYYY-MM-DD>`.*
2. **The consumer list is stale.** Real consumer set today: `<n>` occurrences across `<m>`
   files — `<enumerate: source, view/UI layer, tests, fixtures, docs, instruction files>`.
   *Verified: repo-wide search, `<YYYY-MM-DD>`.*
3. **`<Scope item that is now additive rather than corrective, or vice versa>`** — `<detail>`.
   *Verified: `<method>`, `<YYYY-MM-DD>`.*

## Decision

`<The recommended option, stated in one sentence, with the reasoning that makes it obviously
right rather than merely acceptable.>`

Rejected:

- **`<Alternative A>`** — `<the concrete reason, not a preference: it collides with an existing
  meaning / it breaks a public contract / it moves the cost rather than removing it>`.
- **`<Alternative B>`** — `<reason>`.

*Rejected alternatives are mandatory. Without them the first reviewer who has the idea you
already discarded spends an hour rediscovering why it doesn't work.*

Explicitly **out of scope** / left alone: `<items evaluated and deliberately not changed, with a
one-line reason each>`. Every deferral here also gets a tracked issue.

## Execution plan

*Numbered phases, each independently shippable, each ending in its own gate. The gate is a
command or an observable condition — never "looks right". A phase with no gate is a wish.*

### Phase 1 — `<Characterisation / lock the current behaviour>`

`<What to assert before changing anything: exact values, existing outputs, current contract.>`
Gate: `<test suite>` green and banked as the baseline.

### Phase 2 — `<The mechanical change>`

`<Files and the order to touch them, including any ordering trick — e.g. rename the type first
so the compiler surfaces the string-literal usages.>` Zero behaviour change.
Gate: type-check clean + full suite green with **byte-identical outputs**.

### Phase 3 — `<Docs, glossary, or instruction-stack follow-through>`

`<Where the change has to be reflected outside source code: style guide, README, agent
instructions, API docs.>`
Gate: repo-wide search for the old term returns zero hits outside history.

### Phase 4 — `<Verify + ship>`

`<Verification specific to this change — the manual check, the screens to render and read, the
data condition to reproduce.>`
Gate: review pass complete → PR opened linking the ticket → tracker status updated.

## Sizing + tiering

- **Size:** `<XS | S | M | L | XL>` — `<the one thing that makes it that size, and where the
  risk actually sits>`.
- **Who executes:** `<per phase — which model tier or which person/agent, and why: mechanical
  phases go to a cheaper tier, judgment phases stay with the stronger one>`.
- **Expensive suites:** `<required | not required>` — `<why: no behaviour change and no
  end-to-end spec touches this code / this alters a user-visible flow so browser coverage is
  mandatory>`.
- **Net LOC expectation:** `<for removal or migration phases, the expected net-negative on
  product code, tests excluded>`.
