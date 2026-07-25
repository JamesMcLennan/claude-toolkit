# Taxonomy template

Fill this in once per project, then commit the resulting `.claude/issue-tracker.json`. Until it
exists, the skill runs in light mode (kind labels only) or PR-description mode — both correct, both
less useful than a real taxonomy.

Define the vocabulary from what the repo **already uses**. Start with `gh label list` and the
board's existing status column names; codify what's there before adding anything new. A taxonomy
invented ahead of the work describes an imaginary project.

## Axis 1 — Kind (exactly one per issue)

The single label that decides how the item is read at a glance. Keep this list short — four or
five entries. If you need a sixth, it is probably an area or a type.

| Kind | Use for | Issue template |
|---|---|---|
| `bug` | A functional defect; something behaves incorrectly. | `bug_report.yml` |
| `<kind>` | … | `<template>.yml` |

**Kind labels map 1:1 to issue templates.** If the repo has `.github/ISSUE_TEMPLATE/*.yml`, derive
the kind vocabulary from those filenames rather than inventing a parallel set — a kind with no
template produces unstructured bodies, and a template with no kind produces unlabelled issues.
Where a template already sets `labels:` in its frontmatter, the kind label is applied automatically
and must not be passed again on the command line.

## Axis 2 — Area (`area:` prefix, one or more)

*What* the issue touches — usually a page, service, or bounded domain. One entry per thing a
person would say they're "working on". Add more than one label when an issue genuinely spans them.

```
area:<surface-1> · area:<surface-2> · area:<surface-3> · area:platform
```

Include exactly one **cross-cutting** area (`area:platform` or similar) for work with no single
owning surface: shared UI primitives, API-wide patterns, auth plumbing, build and CI. Use it
**alone** only when the item is truly app-wide; otherwise name the specific surfaces.

Write a one-line gloss for any area whose boundary isn't obvious from its name — the ambiguous
ones are where mislabelling happens.

## Axis 3 — Type (`type:` prefix, one or more)

The *nature of the work* — the discipline needed to do it. Multi-valued on purpose: a wrong figure
that also needs an API change is two types.

| Type | Use for |
|---|---|
| `type:backend` | Server logic, routes, queries, data flow |
| `type:visual` | Layout, spacing, styling, theming, responsive behaviour |
| `type:accessibility` | Roles, keyboard nav, contrast, screen-reader semantics |
| `type:security` | Auth, isolation, vulnerabilities, input-validation gaps |
| `type:data` | Schema, data model, persistence shape, dead fields |
| `type:ux-copy` | Wording, IA, terminology, confusing flows |
| `type:tech-debt` | Duplication, cleanup, refactor, performance, testing gaps |
| `type:<domain>` | Add one per domain that produces its own class of defect |

Add a domain-specific type for whatever this project gets wrong in its own particular way —
numerical correctness, protocol conformance, migration safety. That entry is where the taxonomy
earns its keep; the generic seven are the same everywhere.

## Statuses and board fields

Statuses are **board fields, not labels.** List them in workflow order — the first is the default
for newly filed issues, the last is terminal.

```
<default> → <queued> → <in progress> → <needs verification> → <done>
```

Other board fields (priority, size, complexity) are set at triage and are deliberately *not* part
of the label axes: they change often, and churning labels pollutes the issue timeline.

## The matching config

```json
{
  "repo": "<owner>/<name>",
  "board": <board-number>,
  "statuses": ["<default>", "<queued>", "<in progress>", "<needs verification>", "<done>"],
  "kinds": ["<kind-1>", "<kind-2>", "<kind-3>", "<kind-4>"],
  "areaPrefix": "area:",
  "typePrefix": "type:",
  "boardScript": "<path/to/board-status-helper>",
  "ghPath": "gh"
}
```

Omit `board` and `boardScript` entirely if the project has no project board — the skill then files
and labels correctly and simply skips status transitions. Omit `ghPath` unless `gh` is off `PATH`.

## Worked examples

Fill a few rows from real issues in *this* repo once the vocabulary is set. Ambiguous cases are the
useful ones — pick issues where the labelling wasn't obvious, since those are what a cold reader
will be unsure about.

| Situation | Kind | Area | Type |
|---|---|---|---|
| A figure renders wrong *and* uses the wrong term | `<kind>` | `area:<surface>` | `type:ux-copy` `type:<domain>` |
| An endpoint accepts a caller-supplied id unguarded | `bug` | `area:<surface>` | `type:security` |
| One pattern implemented four different ways | `<kind>` | `area:platform` | `type:tech-debt` |

## Reproducibility

Keep a setup script that recreates the label set idempotently (`gh label create --force`), and make
it safe to re-run. Labels drift as people add them by hand in the UI; a re-runnable script is what
lets the taxonomy be restored rather than argued about.
