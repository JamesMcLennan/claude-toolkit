---
name: new-project
description: Scaffold a project onto the fleet — run the scaffolder, then interview the user to fill CLAUDE.md and guardrails.json until the contract validates. Manual only; invoke by name with a path, optionally --adopt for an existing repo.
disable-model-invocation: true
argument-hint: "[path] [--adopt]"
---

# new-project

Onboarding a repo onto the fleet is **hybrid**: a deterministic script does the file mechanics, and
you do the judgment. `scaffold.mjs` copies templates, allocates ports, and validates. It cannot
decide what this project's invariants are, what enforces them, or which of the user's habits from a
sibling project are wrong here. That is this skill.

**The failure this skill exists to prevent:** filling the templates with plausible defaults instead
of asked-for answers. A CLAUDE.md full of confident guesses is worse than the TODO markers it
replaced — nobody re-reads a file that looks finished.

Paths below are relative to `${CLAUDE_PLUGIN_ROOT}`.

---

## 1. Greenfield (default)

**Confirm before running anything.** Name (slug), absolute path, tier (`full` for anything
maintained; `light` for a spike or archive — existence and drift checks only). Do not infer the
tier; ask.

```
node ${CLAUDE_PLUGIN_ROOT}/scripts/scaffold.mjs --path <dir> --name <slug> --tier <full|light>
```

It writes `CLAUDE.md` (templated, TODO markers intact), `.claude/guardrails.json` (with `project`
set), `.claude/settings.json` (only if absent), appends the `.gitignore` stanza, registers the
project on the fleet — `full` gets a dev/e2e port pair, `light` registers without ports — and ends
by printing the contract findings. stdout is one JSON object; read `actions`, `warnings`, and
`contract.findings` from it.

**Then run the interview** — `references/interview.md`, in its order. It is written as questions
with a *why* and the config each answer feeds. Work through it, then fill every TODO marker:

| CLAUDE.md section | Filled from | Also written to |
|---|---|---|
| Identity line, Stack, Repo/Local | Q1 stack | — |
| `## Project Structure` | Q2 layout + Q3 canonical route/handler pattern | — |
| `## Core Invariants` | Q4 what must never happen | `denyBash`, `denyEdit`, `seamGuards` |
| `## Definition of Done` | Q5 verification commands | `verify.typecheck` / `verify.test` / `verify.e2e` |
| `## Commands` | Q1 + Q5 | — |
| `## Guardrails & Hooks` note | Q6 deliberate deviations | `notes.inversions` |
| `## Docs & Issues` | Q7 issue tracking | `.claude/issue-tracker.json` |

**Every Core Invariants bullet must name its enforcer** in the italic `*(...)*` form. Propose the
enforcer from what actually exists — a `denyBash`/`denyEdit`/`seamGuards` rule you are about to
write into guardrails, a plugin agent archetype, a lint rule, a CI step. If the honest answer is
"nothing catches this", write `*(reviewer only)*` and say so out loud; that is a real finding about
the project, not a formatting problem. An invariant nobody enforces is already false somewhere.

Mirror the DoD commands into `guardrails.json` `verify` **verbatim** — a DoD that says one thing and
a hook that runs another is the drift this whole contract exists to prevent.

Delete template sections the project does not need (`## Key Domain Files`, `## Subagents`,
`## Skills` when there are none) rather than leaving their placeholder rows. And REPLACE the
template's EXAMPLE invariant bullet with real ones — it cites an example file path, which trips
`no-stale-file-refs` the moment the repo grows a real top-level directory matching its first
segment (the check skips paths whose first segment doesn't exist yet, so a fresh scaffold looks
deceptively clean).

---

## 2. Brownfield (`--adopt`)

```
node ${CLAUDE_PLUGIN_ROOT}/scripts/scaffold.mjs --path <dir> --name <slug> --tier <t> --adopt
```

This **writes nothing**. It reports what is already there: existing `CLAUDE.md`/`AGENTS.md` and
their first heading, `package.json` name and which scripts look like dev/test/typecheck/lint/e2e,
lockfile and package manager, testing configs, schema-ish artifacts (`prisma/`, `drizzle/`,
`migrations/`, `*.sql`), existing `.claude/` contents, and git remotes.

**Present that report to the user and confirm every derived default explicitly, one at a time.**
Do not batch them into "does this look right?" — the report is evidence, not agreement.

> The classic failure: carrying a sibling project's habits into a repo where they are wrong. A deny
> rule blocking `migrate` is correct in a `db push` project and actively hostile in one whose
> legitimate workflow *is* migrations. When adoption surfaces a conflict like this, the answer is
> almost never a deny rule — it is a line in `notes.inversions` recording that the deviation is
> deliberate. The scaffolder reporting `prisma/` or `migrations/` is a prompt to ask, never a
> licence to assume.

Specifically confirm, never infer: which detected script is the *blocking* test gate vs. an
expensive suite; whether `migrations/` reflects the intended workflow; whether existing `.claude/`
agents or skills should stay (check them against the contract's reserved names); which remote is
canonical.

**Existing context is folded in, never clobbered.** `--adopt` never writes `CLAUDE.md`, even with
`--write-missing`. Read the existing `CLAUDE.md`/`AGENTS.md`, keep its content, and restructure it
under the contract's required H2 headings — `## Core Invariants`, `## Project Structure`,
`## Definition of Done`, `## Commands` (full tier; `light` needs only the first and last). If the
repo already has an `AGENTS.md` that other tools read, leave it in place and have `CLAUDE.md` point
at it rather than duplicating it.

Once the derived defaults are confirmed, write the missing machinery:

```
node ${CLAUDE_PLUGIN_ROOT}/scripts/scaffold.mjs --path <dir> --name <slug> --tier <t> --adopt --write-missing
```

which writes only what does not exist (`.claude/guardrails.json`, the `.gitignore` stanza) and
registers the project on the fleet. Then edit `CLAUDE.md` yourself.

---

## 3. Both paths: iterate to green

Re-run the validator after each round of edits:

```
node ${CLAUDE_PLUGIN_ROOT}/scripts/validate-contract.mjs <dir> --tier <full|light>
```

Exit `0` clean, `1` warnings only, `2` violations. **Iterate until it exits 0**, or until every
remaining finding is one the user has explicitly acknowledged as deferred — say which, and why, in
the final summary. Never silence a check by half-complying with it; if a check is genuinely wrong
for this project, that is a `notes.inversions` line.

Expect exactly these findings on a fresh greenfield scaffold, and treat them as the interview's
to-do list: 3× `verify-commands-resolve` (the template's TODO command strings in
`verify.typecheck`, `verify.test`, `lint.default`) and 1× `port-wiring` (no `package.json` yet).
All clear when the interview lands. `no-stale-file-refs` stays silent on a fresh scaffold — but see
§1: the EXAMPLE invariant bullet will trip it later if not replaced.

If ports were allocated but `package.json` has no `dev` script yet, `port-wiring` warns. Wire the
allocated ports into `package.json` (`dev`/`start` → `--port <dev>`) and any Playwright config
(`webServer` + `baseURL` → `<e2e>`) as part of the interview, not afterwards.

**Final summary — state all four:**

1. Ports allocated (dev / e2e), or that a `light` project has none.
2. Files written and files deliberately left alone.
3. Contract status: exit code, and each remaining finding with its disposition (fixed / deferred by
   the user / recorded as an inversion).
4. Everything **derived** vs. everything **confirmed**, as two separate lists — the last question in
   `references/interview.md`. The user needs to see which facts they asserted and which ones you
   inferred on their behalf.
