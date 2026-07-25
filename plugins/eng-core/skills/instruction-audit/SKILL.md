---
name: instruction-audit
description: Audits a project's instruction stack — CLAUDE.md, skills, agent definitions, hooks and settings, README, style guides — for contradictions, stale references, and rules that outlived the regime they were written for. Use at epic or milestone closeout, on a recurring quarterly cadence, after any large rename or refactor, whenever two instruction sources disagree, and whenever an agent confidently follows guidance that turns out to be wrong. Also use when writing or fixing instruction files, for the authoring standards they should meet. A system maintained by model N preserves the errors model N cannot see; this audit is the countermeasure.
---

# Instruction Audit

## 1. Why this exists

Instruction files decay silently. Code gets renamed, regimes change — a hook starts automating
a step a doc still tells you to do by hand, two agents merge into one, a path moves — and every
stale line left behind actively misleads the next model that reads it. Weaker models are hurt
worst by this, not least: they trust the instruction file over the code, because that is
literally the job an instruction file asks of them. The instruction stack was tuned once by a
strong model reading carefully; this skill is how a weaker model keeps it true later, without
that strong model in the room. Treat every audit as paying down interest that has been quietly
accruing since the last one, not as an optional tidy-up.

## 2. Inventory pass

Enumerate every instruction artifact before judging any of them, and note a line count for each
— completeness matters here more than speed, because contradictions live precisely in the files
nobody rereads.

Discover the stack rather than assuming it. Glob for all of the following, and expect a repo to
carry only some of them:

```
CLAUDE.md  CLAUDE.local.md  **/CLAUDE.md  **/CLAUDE.local.md
.claude/skills/**/SKILL.md  .claude/skills/**/references/**
.claude/agents/*.md
.claude/settings.json  .claude/settings*.json
.claude/hooks/**              # every script the settings files point at
README*  CONTRIBUTING*
docs/**/*.md                  # style guides, architecture notes, runbooks
AGENTS.md  .cursorrules  .github/copilot-instructions.md
.github/ISSUE_TEMPLATE/**  .github/PULL_REQUEST_TEMPLATE*
```

If the repo IS a plugin or marketplace source (a `.claude-plugin/` directory is the tell), the
instruction stack lives under the plugin layout instead — add:

```
.claude-plugin/*.json  plugins/*/.claude-plugin/*.json
plugins/*/skills/**/SKILL.md  plugins/*/skills/**/references/**
plugins/*/agents/*.md  plugins/*/*.md
plugins/*/hooks/**  plugins/*/schemas/**  plugins/*/standards/**
```

Four discovery rules that catch what a plain glob misses:

- **Nested CLAUDE.md files count.** A monorepo package or app directory can carry its own, and a
  directory-scoped file contradicting the root one is a classic finding.
- **Follow every citation.** Any path a CLAUDE.md or skill names by string is part of the
  inventory even if the glob list above wouldn't have found it — and a citation pointing at a
  file that no longer exists is itself a finding.
- **Hook scripts are instructions.** They encode behavior the prose describes; read them, don't
  just note that they exist.
- **Include memory or notes files if the environment exposes them.** They get quoted into context
  and drift exactly the way a checked-in doc does, just invisibly.

Do not start judging contradictions mid-inventory. A partial pass produces partial findings, and
the missed file is disproportionately likely to be the one holding the stale claim, precisely
because it's the one nobody opens.

## 3. The four questions

Run all four questions over the whole inventory, not file-by-file — most real findings are
cross-file by nature and won't show up if you read one document at a time.

**(a) Where do artifacts contradict each other?** Quote both sides with `file:line`. A
contradiction you can't point to precisely is a suspicion, not a finding — don't report it until
you can cite both sources.

**(b) Which rules exist to manage a model or regime that no longer exists?** Look for guardrails
written for a failure mode that's since been closed off another way, recipes for steps a hook
now automates, and hardcoded facts (agent counts, file paths, model names) that were true when
written and have since drifted.

**(c) Which documents teach by bad example** — violating the very pattern they prescribe? A
style guide with a code sample that breaks its own rule is worse than silent, because a model
reading it pattern-matches on the example, not the prose around it.

**(d) What is dead?** Verify every file path, function name, route, agent name, and command
against the actual code with Grep — never trust an instruction file's claim about the codebase,
including this one's own claims about the codebase it's checked into. "The doc says the function
is called X" is not verification; grepping for `X` and confirming it's still there is.

## 4. Report first, fix second

Output a findings table — `file:line`, the claim, the verified reality, a proposed action of
fix / delete / keep-with-reason — and stop there. Do not apply any fix in the same pass that
found it.

The reason for the hard stop: an auditor that both finds and fixes will, sooner or later,
auto-delete a rule it didn't have enough context to recognize as load-bearing. Deletions get
adjudicated by the human or the strongest model available, not by whichever pass happened to
notice the drift. Once deletions and fixes are approved, the mechanical ones — the ones with an
exact `file:line` and an exact replacement string — are exactly the kind of work to hand to a
junior-tier sweep with the fix spelled out verbatim; see `delegate-work` for how to
write that brief so it doesn't drift into a judgment call the junior tier isn't equipped to make.

When you move into the fix phase and are actually rewriting instruction files, load
`references/authoring-standards.md` first — a fix written to the wrong standard is the next
audit's finding.

## 5. Precedence when sources disagree

When two sources conflict, the ranking is: **code > schema > hooks/settings > CLAUDE.md >
skills > README**. The reasoning is mechanical, not political — code and schema are the actual
runtime behavior, hooks and settings execute and can't be argued with, and everything below that
is prose someone wrote about the system, which is exactly the layer that goes stale first. The
higher source wins the disagreement; the lower one gets the fix.

"Schema" here means whatever machine-enforced second source of truth the project keeps alongside
its code — a database schema, a generated API spec, a protobuf or type-definition package, an
infrastructure-as-code manifest. It ranks below code because code is what runs, and above
everything else because it is generated from or enforced against reality rather than written
about it.

A concrete behavioral shape to expect: a testing doc reads "never execute tests yourself," while
an agent definition and a stop hook both run the type-checker and test suite automatically on
every relevant change. The hook is reality; the doc is a description of a regime that was already
replaced. Precedence says fix the doc, not the hook — and specifically not by disabling the
automation to make the old prose true again.

## 6. The ratchet

An audit is a backstop, not the primary defense — the cheaper move is to never accumulate the
drift in the first place. After any rename, file move, or regime-change PR, grep the whole
instruction stack for the old identifiers as part of that PR's own review. Catching a stale
reference the day it's created costs one grep. Catching it a year later costs a full audit pass
plus however many times a model was misled by it in between. The periodic audit in this skill
exists to catch what the ratchet missed, not to replace it.

## 7. Worked example

A module rename is the canonical case, because it leaves residue in layers nobody thinks to open.
Take a PR that splits `src/core/billing.ts` into `src/core/invoices.ts` and
`src/core/payments.ts`. The code change is clean, imports are updated, CI is green, and the
instruction stack is never touched. Six weeks later the four questions find three layers of
wreckage:

1. **Question (d) — dead references.** Two skills still cite `src/core/billing.ts` by path when
   telling a model where the billing logic lives. Grep confirms no such file. A model following
   either skill starts by reading a path that doesn't resolve, then improvises.
2. **Question (a) — contradiction.** The root `CLAUDE.md` file map lists `billing.ts` under key
   domain files; the architecture skill lists the two new files. Both are citable with
   `file:line`, and they flatly disagree about how many modules exist. Precedence says the code
   wins and `CLAUDE.md` gets the fix.
3. **Question (c) — teaching by bad example.** The style guide's worked import snippet still
   imports `computeInvoiceTotal` from the old module — a copy-pasteable example that would not
   compile, and the thing a model actually pattern-matches on.

The same pass also turns up one finding with no connection to the rename, surfaced only because
the inventory was complete: a `CONTRIBUTING.md` step telling contributors to run the formatter by
hand, written before a pre-commit hook started doing it. That's question (b) — a guardrail for a
regime that no longer exists, sitting in the file nobody had reopened since it was written.

The pattern to expect going in: drift clusters tightly around renames and regime changes, not
around random typos scattered evenly through the stack. If a milestone renamed a module, merged
two agents, or replaced a manual step with a hook, that is exactly where to point the next audit
first.

## 8. When you're writing, not just auditing

Auditing and authoring are the same loop half a turn apart — most fixes this skill produces are
new or rewritten instruction text, and text written to a vague standard drifts again immediately.
Load `references/authoring-standards.md` whenever you are:

- writing or rewriting a skill, a `CLAUDE.md`, or an agent definition;
- applying an approved fix from an audit's findings table;
- deciding whether guidance belongs in a skill, in `CLAUDE.md`, or in a `references/` file;
- deciding whether an installed skill still earns its always-on description cost.

It covers the skills-first rule, description and trigger discipline, the description budget every
installed skill charges against every session, scenario-based agent elicitation, and the rule
that a drift fix must also update the standard so that class of drift can't recur.
