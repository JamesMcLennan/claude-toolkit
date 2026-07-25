---
name: review-diff
description: Review a diff, PR, or change set like a senior engineer who has watched codebases fail — a catalogue of recurring bug classes, each with the question that catches the next instance. Use for every pre-PR review, any request to "review this diff/PR/change", before merging multi-file changes, and whenever a change touches a number, a cache, a third-party import, or a second surface. This is the discipline any reviewer agent executes at its review gate, and the checklist to run inline when reviewing by hand. Covers dual-compute divergence, stale-closure optimistic updates, runtime-environment blindness, read-back parity, tests that pass on wrong behaviour, duplicated calculations, doc–code drift, surface and state coverage, and the findings format.
---

# Review a diff

A checklist over a diff is only as good as the failures it was built from. Reviewing a generic
diff against a generic list of smells finds generic bugs. Reviewing against the specific ways
software has actually broken finds the *next instance of the same failure* — which is the bug most
likely to recur, because whatever produced it the first time is usually still true of the code.

So this skill is not a style guide. It is a catalogue of bug classes. Each section is:

- **the class** — a short narrative of how it goes wrong, because the narrative is what makes the
  class recognisable in an unfamiliar diff;
- **Ask** — the one question that surfaces the next instance;
- **Instance** — a real, anonymised failure that shipped, so the class stays concrete.

Every class below is portable: none of it depends on a particular framework, ORM, or domain.
Framework-flavoured examples are marked as *examples* — the class outlives the framework.

## Project extensions

This catalogue is the portable core. Every codebase also accumulates its **own** bug classes —
the ways *that* system, with *that* team and *that* architecture, has broken before.

**If the project has a skill whose name ends in `-review-instances` (or the project `CLAUDE.md`
names a review-extension skill), load it** — it carries this project's own accumulated bug classes
and instances in the same format, and it is where domain invariants (money math, tenant isolation,
permission scoping, process gotchas) live. Run it *alongside* this catalogue, not instead of it.

To author or extend such a skill, use `references/bug-class-template.md` in this skill directory.

---

## 1. Read the tests first

Tests are the author's stated intent; the diff is what they actually did. The gap between the two
is the highest-yield thing you can look for — higher-yield than reading the implementation cold,
because it tells you *where to look* before you have looked.

Then read the diff twice: once for what changed, once for what *should* have changed but did not.
Missed call sites. A doc that still describes the old behaviour. A sibling surface — list view,
export, notification, report — that renders the same data and was never touched.

Ask: "If I only read the test file, what would I expect the implementation to do — and does it?"

## 2. Dual-compute divergence

Any figure computed in two places — client preview and server save, list total and detail total,
badge and the underlying total, cached summary and live query — will drift the moment either
side's inputs change without the other noticing. Nobody ships this on purpose; it arrives because
the second computation was cheaper to write than the plumbing to share the first one. It stays
because both sides are correct on the day they are written, and the divergence only appears when a
rule changes months later and only one site is updated.

Ask: "Is this number derived twice, from two different input sets, that have to be kept in sync
by hand?"

Instance: one codebase computed an income-allocation preview independently in a client wizard and
in the server write path, and the server trusted several client-supplied values rather than
re-deriving them. An audit found **four separate divergences** from that single root cause — items
the client showed that the server never persisted, a rounding remainder handled differently on
each side, an overflow banked without server-side validation, and a fourth reconciliation gap. Not
one bug: a *class* of bug from one decision. The durable fix is not patching each divergence — it
is making one side authoritative and having it reject payloads that disagree. If a new diff adds a
fifth place that recomputes the same figure, that is this class recurring, not a new bug.

## 3. Stale-closure optimistic updates

The client-only sibling of §2. An optimistic-update callback that sends a **reconstructed whole
object** — `onUpdated({ ...entity, changedField })` — captures `entity` from the render that
created the handler. Fire two per-field commits back to back and both closures hold the *pre-edit*
object; whichever async save resolves last spreads its stale copy over the parent's state,
silently wiping the other field's value. (React example, but the class is general: any UI that
merges an optimistically-rebuilt snapshot captured at handler-creation time.)

The nastiest property is the failure signature. The persisted data stays **correct** — only the
rendered view corrupts. So unit tests pass, and any end-to-end test that asserts against the
datastore passes too, while the user is looking at a wrong number.

Ask: "Does this callback carry a full object rebuilt from a render-time closure, when the commit
only changed one field?"

The fix is a **delta contract**: send `{ id, changedField }` and let the parent merge by id. And
the test must **exact-match** the payload (`toHaveBeenCalledWith({ id, field })`, never a
partial/`objectContaining` matcher) — an extra field in the payload *is* the regression signature,
so a loose matcher cannot catch the regression it exists to catch.

Instance: one codebase had an editor pane with eight per-field autosaves, each sending the whole
entity spread plus its own field. Committing two fields in quick succession left the pane showing
a zero balance while the datastore held the real value. The component it was cloned from never had
the bug — its callback was a payload-free `onSaved()`. The class was *introduced by the clone*,
when someone made the callback carry data. Cloned components inherit structure, not safety.

## 4. Runtime-environment blindness

Code that runs clean on a development machine can die in production, because the machine you
tested on and the machine that runs the code are not the same environment: different OS, different
bundler behaviour, different globals present at start-up, different filesystem layout.

Ask: "What does this module touch **at import time** — DOM globals, native binaries, filesystem
paths, worker assets — and is that guaranteed to exist in the deployed runtime, not just on my
machine?"

Instances (one codebase, one dependency, two distinct failures):

- A document-parsing library transitively pulled in a renderer that constructed a DOM-only object
  (`new DOMMatrix()`) **at module top level**. The server runtime has no such global; the renderer
  self-polyfilled it from a native binary that happened to be installed on the developer's OS but
  not inside the deployed container. It worked locally and crashed only in production — the worst
  possible failure shape, because local green is normally the strongest signal you have.
- The fix required resolving the renderer's **worker asset** by glob rather than a plain relative
  import, because bundler de-hoisting can silently drop a file that a relative path assumed would
  be co-located. Nothing errors at build time; the worker is simply absent at run time.

Follow-ups from the same review hardened the seam rather than the symptom: force the dangerous
dependency to be importable **only** through the one wrapper module that installs the polyfill —
enforced by a lint rule (`no-restricted-imports` or equivalent), not a code comment — and wrap the
call so a malformed input throws into a 4xx rather than an unguarded 500.

If a diff adds a third-party import that touches native bindings, DOM globals, or worker/asset
files, check that it routes through the module owning the platform-safety seam, and that a
**mechanical** guard enforces the boundary. A convention nobody can violate accidentally is worth
more than a convention everybody agrees with.

## 5. Read-back parity

Whatever a confirmation screen, receipt, detail pane, or success toast displays must be re-derived
from what was **persisted** — not carried over from the in-memory form state still sitting on the
client. If the read-back path quietly reuses the form's own numbers, the UI will "confirm" a value
the server never saved.

Ask: "If the server had saved something different from what the form last held — a rounding
adjustment, a clamped value, a partial write, a server-side default — would this screen show the
form's number or the persisted one?"

Instance: one codebase's confirmation surface rendered the wizard's local state after submitting.
Where the server applied its own adjustment on write, the user was shown their own input echoed
back as though it were the saved record — a lie the system had no way to detect, because both
values came from the same client memory.

## 6. Tests that pass on wrong behaviour

A surprising expected value in a test is a bug report wearing a fixture's clothes, not evidence
that the code is correct. If you, the reviewer, cannot derive the asserted number from the domain
rules **without reverse-engineering it from the implementation**, stop.

A passing test over wrong behaviour is worse than no test: it cements the bug, and it makes every
later diff look "safe" against it. The suite being green is a statement about consistency, not
correctness.

Ask: "Can I derive this expected value independently, from the stated rules, without reading what
the code produced?" If no — block it. Do not wave it through because the suite is green.

The corollary at authoring time: never write a test that passes on behaviour you suspect is wrong.
Surface the suspicion and get the behaviour settled first.

## 7. Duplicated calculations

When the same calculation appears in more than one place, it *will* drift. This is §2 at rest
rather than in flight: no client/server split needed, just two functions that both know how to
compute a window, a total, a threshold, or an eligibility rule. Each is correct on the day it is
written. The second one exists because finding the first was harder than retyping it.

Ask: "Has this calculation been written somewhere else in the codebase already — and if I change
the rule tomorrow, how many places must I remember?"

During review, actively grep for the calculation, not just read the diff. The fix is one tested
helper in a shared module and call sites that delegate to it. If consolidating is out of scope for
the current change, say so explicitly and file it — do not silently leave the duplication.

Instance: one codebase computed a billing-cycle date window **three** ways — two inline at call
sites and one via a shared helper that already existed and had simply not been found. The inline
copies disagreed at month boundaries.

## 8. Engineering bar and honest deferrals

Line count is not the metric; design is. A net-**positive** diff is fine when the extra lines buy
real reuse, clarity, or maintainability: shared primitives properly implemented, single
responsibility respected, code that is testable and readable. It is not fine when the lines are
ceremony.

Equally: do not over-engineer. Extract a shared abstraction when there is — or imminently will be
— a second consumer, not speculatively for one. A premature abstraction costs more than the
duplication it prevents, because it constrains the second use case before that case is known.

Ask: "Do the added lines buy reuse, clarity, or testability — or are they generality nobody has
asked for yet?"

And keep deferrals honest. If something in the diff should be cleaned up but not in this change —
divergent hand-rolled implementations of a pattern, a duplication too broad to fix here, a
follow-up hardening — **say so and record it**, with the reason. Two failure modes to reject: the
silent leave-behind (nobody knows the debt exists), and the scope grab (an unrelated refactor
smuggled into a focused change, making it unreviewable). Name it, file it, move on.

## 9. Doc–code drift

If the diff renames, moves, or retires anything — a function, a route, a model, a concept — search
the *instruction stack* for the old name before approving: project instruction files, skills, agent
definitions, READMEs, docs, onboarding guides, comments that cite a path.

Stale guidance is not untidiness. It actively misleads the next reader — human or agent — who acts
on the old name in good faith, and it does so with the full authority of a checked-in document.
Documentation that lies is worse than documentation that is missing.

Ask: "What names does this diff retire, and where else does the repository still assert them?"

This is the single-diff version of the check; a periodic sweep across the whole instruction stack
is a separate exercise.

## 10. Surfaces and states

A UI change reviewed on one surface is half-reviewed. Check:

- **Narrow and wide viewports** — not just whichever one the screenshot in the PR happens to show.
- **Loading, empty, error, success** — all four, not just the happy path that was easiest to
  trigger locally.
- **Alternate color schemes** (dark mode), **reduced motion**, and **keyboard/focus** order.
- **Sibling surfaces** rendering the same data — the list as well as the detail, the export as
  well as the screen, the notification as well as the page.

Ask: "Did I actually look at this in a second viewport and a second color scheme, or am I assuming
it is fine because the first one was?"

Defer to the project's own style guide for concrete thresholds — tap-target sizes, focus-ring
specs, contrast ratios, ARIA state attributes on toggles. This section says *look*; the project
says *at what*.

## 11. Findings format

Every finding carries four things:

1. **`file:line`** — where.
2. **One sentence** — what the defect is.
3. **A concrete failure scenario** — the inputs or state that trigger it. Not "this could
   theoretically be a problem": if you cannot name the conditions under which it breaks, you have a
   preference, not a finding.
4. **The owner** — who or which role fixes it.

Keep severity honest. **BLOCK** is for invariant breaks: data loss, security or isolation failures,
domain-correctness violations the project has declared inviolable. Everything else is **WARN** — a
finding to route and track, not a hostage that stalls the change.

Severity inflation destroys a review's usefulness faster than missed findings do: once everything
blocks, nothing does, and the author starts arguing with the review instead of reading it.

Findings that will not be fixed in this pass still get **filed**, not dropped. An unrecorded
finding is a finding you will pay to rediscover.

## 12. Adding to the catalogue

When a bug ships, the review that missed it was reviewing the wrong list. Add the class — not the
one-off fix — using `references/bug-class-template.md`: portable classes belong here, project-
specific ones belong in that project's `-review-instances` extension skill.
