# Authoring Standards for Instruction-Stack Artifacts

Standards for **writing** the files `instruction-audit` audits. Load this when creating a skill,
rewriting a `CLAUDE.md`, defining an agent, or applying an approved fix from a findings table.

---

## 1. Behavioral guidance goes in skills, not standalone docs

Any guidance about *how work should be done* — how to plan, orchestrate, review, test, triage —
belongs in a `SKILL.md`, not in a playbook doc under `docs/` and not inlined into `CLAUDE.md`.

**Why:** skills load on demand at the moment they're relevant, and they're portable — a skill
promoted to the user level or packaged in a plugin is inherited by every future project. A
standalone doc sits unread unless something happens to cite it, and text pasted into `CLAUDE.md`
is paid for in every single session whether or not the task needs it.

The split:

| Content | Home |
|---|---|
| Procedural / judgment guidance ("how to review", "how to plan a phase") | `.claude/skills/<name>/SKILL.md` |
| Project facts that are always relevant (stack, invariants, commands, layout) | `CLAUDE.md` — thin |
| Long tables, exhaustive checklists, API surface, worked examples | `references/*.md` beside the skill |
| Deterministic enforcement (blocking, linting, auto-running) | a hook, not prose |

`CLAUDE.md` stays an always-on **spine**: the handful of invariants that must never be violated,
plus pointers naming the skills that carry the detail. If a section of `CLAUDE.md` is only
relevant to some tasks, it wants to be a skill.

## 2. Writing a skill

**Description — the only part that's always in context.** Write it in the third person and make
it *pushy*: name the concrete moments the skill applies, in the vocabulary a user or a model
would actually use at that moment. "Use when reviewing code" underfires. "Use for every pre-PR
review, any request to review code or a PR, and before merging multi-file changes" fires.
Include the *shouldn't* boundary when a neighbouring skill would otherwise steal the trigger.

**Validate the description against ~10 queries** before shipping it — roughly five that *should*
trigger it and five that *shouldn't* (including at least two that a sibling skill should win).
If a should-trigger query doesn't obviously match the description text, the description is wrong,
not the query.

**Body — imperative, and it carries the *why*.** Write instructions, not descriptions of
instructions: "Quote both sides with `file:line`" rather than "it is important that sources be
cited." Then give the reason in one or two sentences. A rule without its rationale gets deleted
by the next audit for looking arbitrary, or misapplied by a model that can't tell which
edge cases it was written for. A rule *with* its rationale can be checked against reality — and
that is exactly what makes drift detectable later.

**Keep bodies under 500 lines; aim well under.** Past that, push detail into `references/*.md`
and link it from the body with a one-line statement of when to load it. Progressive disclosure is
the point: the body is what gets read every time the skill fires, the references are what get
read only when the specific case comes up.

**When updating an existing skill, preserve its name and directory.** Renaming a skill orphans
every citation across the stack — which is the exact drift class §6 of the parent skill exists to
prevent. If a rename is genuinely warranted, grep the whole instruction stack for the old name in
the same change.

## 3. The description budget

Every installed skill's `name` + `description` is loaded into **every session, always**, whether
or not the skill is ever used. Skills are cheap individually and expensive collectively: thirty
verbose descriptions is a standing tax on every conversation in the project, paid before any work
starts.

Budget accordingly:

- **Keep descriptions lean.** Trigger-rich, yes; padded with the skill's whole philosophy, no.
  Everything that isn't a trigger belongs in the body.
- **Give manual-only workflows `disable-model-invocation: true`.** A skill the user always
  invokes by name (`/deploy`, `/release-checklist`) does not need to be model-discoverable — and
  that frontmatter flag removes its description from context entirely rather than merely
  discouraging it. This is the single highest-leverage lever on context cost.
- **Periodically check what's actually loaded.** Use `/context` and read the skills block as a
  line item. Any skill that has never fired, or whose description is three times longer than its
  neighbours, is a candidate to collapse into a sibling, shorten, or disable.
- **Collapse near-duplicates.** Two skills whose descriptions compete for the same triggers will
  fire unpredictably and cost double. Merge them, or sharpen one description to explicitly cede
  the overlap.
- **Plugin authors: users cannot edit your frontmatter.** A skill shipped in a plugin carries its
  description into every installing project, unfixable downstream short of disabling the whole
  skill. Get the description right — lean, accurate, correctly scoped — *before* release, and
  treat a description change as a user-visible change with the same care as a behavioral one.

## 4. Writing agent definitions

Do not write an agent definition from a generic template and adjust later. **Elicit the
behaviour first, agent by agent, with concrete scenario questions** — "when it finds a bug outside
its scope, does it fix it or flag it?", "what blocks versus what warns?", "does it spec first or
implement directly?" — and only then write the file.

**Why:** the value of an agent definition is almost entirely in how it reacts to edge cases.
Generic templates capture the happy path, which the model would have improvised correctly anyway;
they say nothing about the block-vs-warn line or the fix-vs-flag line, which is where an agent
actually helps or hurts. An agent written from assumptions produces plausible-looking behaviour
that nobody agreed to.

Cover, per agent:

- **Output mode** — advises, or edits files?
- **Gating and severity** — what does it block on, what does it merely warn about?
- **Bug and uncertainty handling** — fixes in place, or reports and stops? What does it do when
  the instructions and the code disagree?
- **Triggers** — the situations it should be reached for, and the ones it should decline.
- **Overlap** — which existing agent it would otherwise duplicate, and where the boundary sits.

Then conform the result to whatever house style the repo's other agents use — same section
ordering, same terseness, same report-format block. An agent definition that reads differently
from its siblings is the one that gets skipped.

Where a set of agents shares a verbatim block (this plugin's agents all embed the escalation
contract), the canonical copy lives in ONE file at the plugin root (`ESCALATION.md` here) and every
edit to it is re-embedded byte-for-byte in each agent — check the sync when auditing, and update
the canonical file first when changing the block.

## 5. A drift fix must also update the standard

When cleaning up drift — visual inconsistency, a violated convention, a rule everyone stopped
following — fix the offending code **and** codify the rule in the governing standard document
(style guide, architecture skill, `CLAUDE.md` invariant) **in the same change**.

**Why:** patching only the instances leaves the standard silent on that exact failure mode, so
the next contributor or agent reintroduces it and no reviewer can cite a rule against them. The
codified version is what makes the next occurrence a citable violation instead of a matter of
taste.

When you codify:

- **Name the anti-pattern explicitly** — "this is drift" — not just the correct form. Reviewers
  match against the failure, not the ideal.
- **List the legitimate exceptions** so a later sweep doesn't re-flag deliberate choices as drift.
  An unlisted exception gets "fixed" eventually.
- **Keep the edit surgical and in the guide's existing voice.** A standards document that reads
  as several people's prose stops being read as one authority.
- **Consider whether the rule can be mechanically enforced.** A lint rule or hook beats a
  paragraph — prose can drift, an executing check cannot. Prose is the fallback when enforcement
  isn't feasible, not the default.

---

## Checklist

Before shipping any instruction-stack change:

- [ ] Guidance is in a skill; `CLAUDE.md` only gained always-relevant facts or a pointer.
- [ ] Description is third person, trigger-rich, lean, and validated against ~10 should/shouldn't
      queries.
- [ ] Body is imperative, states the *why* for each rule, and is comfortably under 500 lines.
- [ ] Detail beyond the body lives in `references/` with a stated load-when condition.
- [ ] Manual-only workflows carry `disable-model-invocation: true`.
- [ ] Existing skill names and directories were preserved, or the rename was grepped stack-wide.
- [ ] Agent behaviour was elicited by scenario before the file was written.
- [ ] Any drift fixed in code was also codified in the governing standard, with exceptions listed.
- [ ] Every path, symbol, command, and agent name written into the file was verified with Grep,
      not assumed.
