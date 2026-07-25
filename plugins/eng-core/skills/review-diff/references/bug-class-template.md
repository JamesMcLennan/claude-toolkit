# Bug-class template

The authoring format for a **project review-extension skill** — a skill named
`<project>-review-instances` (or whatever the project's instruction file names as its review
extension) that carries that codebase's own accumulated bug classes alongside the portable
catalogue in `review-diff`.

Same format both ways: portable classes go in `review-diff`, project-specific ones go here.

## Skill scaffold

```markdown
---
name: <project>-review-instances
description: The bug classes <project> has actually shipped, and the questions that catch the next
  instance. Loaded alongside the portable review-diff catalogue for every pre-PR review of this
  codebase. Covers <two or three named classes>.
---

# <Project> review instances

Project-specific extension of the `review-diff` catalogue. Run both: the portable classes there,
these classes here. Domain invariants this codebase declares inviolable are listed at the end as
BLOCK-severity checks.

## 1. <bug class name>

<One paragraph. How this goes wrong, in narrative form — what the code looked like, why it seemed
reasonable, what the failure signature was. The narrative is what makes the class recognisable in
an unfamiliar diff six months from now; a bare rule is not.>

Ask: "<the one question a reviewer asks of a new diff to surface the next instance>"

Instance: <what actually shipped. In a private repo, link the issue or PR. In a public or shared
one, anonymise: what the component did, what broke, how it was found, what the durable fix was.>

## 2. <next bug class name>

...

## Invariants (BLOCK severity)

- <the project's non-negotiables — data-correctness rules, isolation/scoping requirements,
  layering boundaries — each with the check that verifies it in a diff>
```

## The entry format

Every entry is exactly three parts, in this order:

```markdown
## N. <bug class name>

<one-paragraph narrative>

Ask: "<the question>"

Instance: <what shipped — anonymised, or issue-linked in private repos>
```

Nothing else. No severity tags in the heading, no checklists nested inside an entry. If an entry
needs sub-bullets, they belong under the narrative paragraph, and only when the class genuinely has
distinct variants (for example, one dependency producing two different runtime failures).

## Three rules for good entries

**1. Build from real failures, never hypotheticals.** Every class must trace to something that
actually shipped and actually cost someone time. A catalogue padded with plausible risks trains
reviewers to skim, and a skimmed catalogue catches nothing. If you cannot name the incident, it is
not a class yet — it is a preference, and it belongs in a style guide.

**2. The question generalises; the instance stays concrete.** These pull in opposite directions on
purpose. The `Ask:` line must be answerable against a diff that looks nothing like the original bug
— so strip the specifics out of it. The `Instance:` line must stay specific enough that a reader
recognises the shape when they meet it again — so leave the specifics in. An abstract question over
a concrete story: the question does the catching, the story does the remembering.

**3. Prune classes that stop firing.** A class that has not caught anything in a year is either
fixed structurally (a lint rule, a type, an architectural change now makes it impossible) or it was
never a class. Retire it and say why in the commit. A catalogue that only grows becomes a ritual;
the value is in it staying short enough to actually run. When you retire a class because a
mechanical guard replaced it, note the guard — that is the strongest possible outcome for a bug
class, and worth recording as a pattern.

## Promotion and demotion

- A project class that turns out to be **architecture-independent** — it would fire in any
  codebase with this shape — should be promoted into the portable `review-diff` catalogue, with
  the instance anonymised on the way.
- A portable class that a project has **made structurally impossible** stays in the portable
  catalogue (other projects still need it) but can be noted as neutralised in the project
  extension, with a pointer to the guard that neutralised it.
