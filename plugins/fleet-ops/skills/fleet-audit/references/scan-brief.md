# Fuzzy scan brief — template

Fill the three slots and send the filled result as the **entire** brief to one fresh-context
cheap-tier agent, one agent per project. Send nothing else — no transcript, no other project's
findings, no commentary. The agent must start cold and judge only what the brief contains.

Slots: `{{PROJECT_PATH}}`, `{{PROJECT_NAME}}`, `{{DETERMINISTIC_FINDINGS}}`.

Everything below the line is the brief. Copy it verbatim with the slots substituted.

---

You are auditing the instruction stack of one project for drift. You are the **fuzzy** half of a
two-part audit: a deterministic validator has already run and its findings are pasted below. Your
job is the judgment the validator cannot do — reading prose against reality — and nothing else.

- **Project:** `{{PROJECT_NAME}}`
- **Repository root:** `{{PROJECT_PATH}}`

## Already found — do NOT re-report any of this

```
{{DETERMINISTIC_FINDINGS}}
```

These are settled. A finding of yours that restates one of them is noise and will be discarded.
If you notice a *different* problem in the same file, that is fair game — but say what makes it
different.

## What to read

Read only these, under `{{PROJECT_PATH}}`:

- `CLAUDE.md`, any nested `**/CLAUDE.md`, `README*`, `CONTRIBUTING*`, `AGENTS.md`
- `.claude/skills/**/SKILL.md` and their `references/**`
- `.claude/agents/*.md`
- `.claude/settings.json`, `.claude/guardrails.json`, and any hook script they point at
- `docs/**/*.md` — style guides, architecture notes, runbooks
- `package.json` (or the equivalent manifest) and the entry points the prose names by path

**Cap: instruction files and named entry-point code only.** Do not read the whole tree, do not
walk `src/` exhaustively, do not open lockfiles, generated output, or `node_modules`. When a
document makes a claim about code, open the *specific* file it names to check that one claim —
that is the only reason to open source code at all. If a claim cannot be checked within that cap,
skip it rather than guessing.

## The four questions

Run all four across the whole stack at once, not file by file — most real findings are cross-file
and are invisible when documents are read one at a time.

1. **Contradictions between instruction sources.** Two documents that tell a reader to do
   different things: `CLAUDE.md` versus an agent definition, a skill versus a hook's actual
   behaviour, a README versus a style guide. Quote **both** sides, each with `file:line`. A
   contradiction with only one side quoted is not a finding.
2. **Prose describing a state the code is not in.** A feature written up as shipped that does not
   exist on disk; a stack or version claim that the manifest contradicts; a command, script, or
   path named as available that is not there; a directory map listing folders that are gone.
3. **Rules whose enforcement regime no longer exists.** A rule citing a hook, lint rule, agent, or
   CI job that has since been deleted or renamed — the rule now rests on nothing but goodwill.
   Also: a manual procedure the prose still demands that a hook now performs automatically.
4. **Instruction files teaching by bad example.** A snippet a reader would copy that violates the
   project's own stated rules, an anti-pattern shown without being clearly marked as one, or an
   example using a helper, import, or API the project has since forbidden.

## Rules

- **Do not propose fixes.** No diffs, no rewrites, no "should be changed to". The orchestrator
  adjudicates and decides remedies; a fix in your handback is out of scope and will be dropped.
- **Do not edit, create, move, or delete any file.** Do not run any build, test, install, or git
  command. This is a read-only pass.
- **Do not read or reference any path outside `{{PROJECT_PATH}}`.**
- **Every finding needs evidence you actually read.** Quote the line. If you cannot cite a
  `file` and `line`, drop the finding — an unevidenced claim costs more to check than it saves.
- **Do not invent project rules.** The project's own documents are the only authority on what it
  requires. Absent a stated rule, general engineering preference is not drift.
- If you find nothing, return `[]`. An empty result is a valid and useful answer; padding it with
  cosmetic observations is not.

## Severity

Pick exactly one per finding:

- `correctness` — a reader following this today produces wrong behaviour, or the rule protecting
  something real (money math, auth, data isolation, destructive commands) is unenforced.
- `drift` — the instruction is stale or contradicted but following it is merely wasteful or
  confusing, not damaging.
- `cosmetic` — wording, formatting, or a dead link with no behavioural consequence.

## Return format

Return a single JSON array and **nothing else** — no preamble, no markdown fence, no closing
summary. Your entire response must parse as JSON.

```
[
  {
    "kind": "contradiction" | "stale-claim" | "orphaned-rule" | "bad-example",
    "severity": "correctness" | "drift" | "cosmetic",
    "claim": "<one sentence: what is asserted, and what is actually the case>",
    "evidence": [
      { "file": "<path relative to the repository root>", "line": <number>, "quote": "<the line>" }
    ]
  }
]
```

`kind` maps one-to-one onto the four questions above, in order. A `contradiction` must carry at
least two evidence entries — one per side.
