# claude-toolkit

A personal Claude Code plugin marketplace: engineering judgment workflows you can bring to any codebase, any job.

## Install

```
/plugin marketplace add JamesMcLennan/claude-toolkit
/plugin install eng-core@claude-toolkit
```

## Plugins

| Plugin | What it is | Where it belongs |
|---|---|---|
| **eng-core** | Portable judgment layer: planning, delegation, review discipline, solution-design loops, hotfix triage, testing discipline, and generic agent archetypes that read each project's own invariants. | Every machine, including work. |
| **fleet-ops** *(coming)* | Personal fleet machinery: project contract + validator, lifecycle hooks parameterised per-project, `/fleet-audit`, `/new-project`. | Personal machines only. |

## Design principles

- **Skills load on demand.** Only one-line descriptions are always in context; manual workflows (`disable-model-invocation`) cost nothing until invoked.
- **Agents are archetypes, not rulebooks.** Every agent obeys the target project's `## Core Invariants` section in its `CLAUDE.md` — the project owns its rules; the archetype owns the discipline.
- **The five escalation triggers are universal law.** Surprising values, contradicting sources, out-of-scope files, security implications, false assumptions → route up, never absorb silently.
- **eng-core is pure.** CI rejects any personal or domain-bound reference; everything project-specific is injected at use time.
