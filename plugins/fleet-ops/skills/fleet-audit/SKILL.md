---
name: fleet-audit
description: Audits every project on the fleet for contract drift — runs the deterministic contract validator per project, delegates a fuzzy instruction-stack scan to cheap-tier subagents, adjudicates the merged findings against each project's declared inversions, and returns one ranked drift report plus per-project fix bundles gated on your approval. Manual only.
disable-model-invocation: true
argument-hint: "[project-name|--all] [--dry-run]"
---

# Fleet Audit

You are auditing a fleet of projects against the fleet-ops contract. Your job is **adjudication**,
not detection: a script does the deterministic checking, cheap subagents do the reading, and you
decide what any of it means. Work through the six steps in order.

**The audit never writes.** Dry-run is the default and the only mode this skill has — every
remedy is a proposal until the user approves it in step 6. `--dry-run` is accepted and redundant;
it is in the argument hint so typing it is never wrong.

## Resolving the scripts

Both scripts ship in this plugin, one directory up from this skill:

```
node ${CLAUDE_PLUGIN_ROOT}/scripts/fleet.mjs list
node ${CLAUDE_PLUGIN_ROOT}/scripts/validate-contract.mjs <projectPath> --json --tier <tier>
```

If `${CLAUDE_PLUGIN_ROOT}` is not set in your environment, resolve them relative to this skill's
own directory instead — the scripts sit at `${CLAUDE_SKILL_DIR}/../../scripts/`. That relation
holds however the plugin is installed. Never copy either script anywhere; call it in place.

## 1. Enumerate

Run `fleet.mjs list`. Audit **every project whose tier is not `ignore`**, unless the invocation
named one project — then audit only that one, resolving the name with `fleet.mjs get <name>`.
`--all` is the default and means the same as no argument.

Take each project's `tier` from the registry and pass it through to the validator; do not infer a
tier from what the project looks like.

**No registry?** `fleet.mjs list` exits 1 saying so. Do not fabricate a fleet and do not go
hunting the filesystem for projects. Say the registry is missing, name the path it looked at, and
offer **single-project mode**: run the whole workflow below against the current working directory
alone, at `full` tier unless the user says otherwise. Offer the same fallback if the named project
has no registry entry.

## 2. Deterministic pass

For each project in scope:

```
node ${CLAUDE_PLUGIN_ROOT}/scripts/validate-contract.mjs <path> --json --tier <tier>
```

Exit codes: `0` clean, `1` warnings only, `2` one or more violations. The JSON carries
`findings: [{ id, severity, message, path? }]`.

**The script is the checker.** Collect its findings verbatim — id, severity and message — into
your working set. Do not re-derive them by opening the files yourself, do not second-guess a
finding you disagree with, and do not add findings of your own in this step. If you think a check
is wrong, that is a defect report about the validator, raised separately; it is not a licence to
edit its output. A non-zero exit is data, not an error to recover from.

Run these serially or in parallel as convenient — they are pure reads and cannot conflict.

## 3. Fuzzy pass (delegated)

For each **full-tier** project only, spawn exactly **one cheap-tier subagent**. Light-tier
projects get the deterministic pass and nothing more — that is what the tier means.

The brief is fixed: `references/scan-brief.md`. Fill its three slots — `{{PROJECT_PATH}}`,
`{{PROJECT_NAME}}`, and `{{DETERMINISTIC_FINDINGS}}` (that project's step-2 findings, so the agent
does not spend its budget rediscovering them) — and send the filled brief as the agent's entire
prompt. Do not paraphrase it, do not append context, and do not attach one project's findings to
another project's agent.

Parallelise across projects: the scans are read-only and touch disjoint trees. Each agent returns
a JSON array of findings and nothing else. If an agent returns prose, proposed fixes, or
unparseable output, discard the malformed parts rather than repairing them by hand, and note the
project as partially scanned in the report.

## 4. Adjudicate

This step is yours. No subagent does it.

**Merge** the deterministic and fuzzy findings per project, dropping fuzzy findings that restate a
deterministic one.

**Subtract declared inversions.** Read `.claude/guardrails.json` in each project and check
`notes.inversions` — an array of deliberate deviations from fleet norms. A finding that matches a
declared inversion **is not drift** and must not appear in the ranked report. Report them instead
as one line per project: *"declared inversions honoured: N (…)"*, listing them. A deviation the
project chose and wrote down is a decision, and re-litigating it every audit is exactly the noise
that makes an audit ignorable. Matching is judgment, not string equality — an inversion reading
"migrations are the correct schema workflow here" covers a finding about migration commands.

**Rank** what survives, in three tiers:

| Rank | Tier | Test |
|---|---|---|
| a | Correctness-degrading now | Following this today produces wrong behaviour, or a guard over money math, auth, data isolation, or destructive commands is currently unenforced. |
| b | Silent drift | Stale, contradicted, or unenforced, but the damage is wasted effort and confusion rather than wrong output. |
| c | Cosmetic | Wording, formatting, dead links. No behavioural consequence. |

For **every** finding, state the rule that put it in its tier — one clause is enough ("rank a:
the invariant naming this hook is unenforced because the hook was deleted"). A ranking without its
rule is unreviewable, and the user cannot overrule what you did not explain.

Where two findings share a root cause, say so and rank the root cause, not each symptom.

## 5. Report

Produce **one** ranked drift report across the whole fleet — rank a first, then b, then c, each
finding tagged with its project — followed by a **fix bundle per project**.

A bundle groups that project's findings into coherent units of work. Each bundle states:

- **What it covers** — the findings, by id or claim.
- **A one-line diff summary** — the shape of the change in one line ("add the missing
  `## Definition of Done` section to CLAUDE.md; delete the two invariant bullets citing the
  removed hook"). A summary, not a diff: no patch bodies in an audit.
- **An execution tier** — *mechanical* work with a pre-derived file:line list goes to a cheap
  tier; work needing a judgment call about what the rule should now say goes to mid or senior.
  Name the tier and the reason. A bundle mixing both should be split.

Close with the fleet-level picture: projects clean, projects with rank-a findings, and any
project that could not be scanned. If the same finding appears across several projects, call it
out as a fleet-wide pattern — that is usually a contract or template defect worth more than the
individual fixes.

## 6. Approval gate

Present the bundles and stop. **Nothing is executed without the user approving that specific
bundle.** Silence is not approval; approving one bundle is not approval of the rest.

For each approved bundle, follow `delegate-work` and dispatch it as its own task **in that
project's own checkout**:

- Its own self-contained brief — the reader starts cold and gets every fact inline: the repository
  root, the findings with file:line, what done looks like, and the verification command.
- An explicit **files-owned** list, plus the files it must not touch.
- **No cross-project writes, ever.** One bundle, one repository. An agent that needs a second
  project's file has found a fleet-level problem and must hand it back to you instead.
- The work lands as a commit or PR **in that project**, never in the toolkit repository, and never
  as an unattended merge.

Every bundle carries its own exit gate: **re-run `validate-contract.mjs` on that project** after
the fix and include the before/after finding counts in the handback. A bundle whose validator
result did not improve is not done, whatever the diff looks like. Fuzzy findings have no automatic
gate — verify those by rereading the cited lines yourself.

Findings the user declines are worth capturing: if the decision is "this is deliberate", the
durable fix is adding it to that project's `guardrails.json` `notes.inversions` so the next audit
honours it in step 4 instead of raising it again.
