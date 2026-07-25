# The fleet-ops project contract — v1.0.0

Every project on the fleet is configured the same way, so that one set of plugin hooks, agents, and
skills works everywhere without per-project archaeology. This document is the human-readable
contract; `contract.v1.json` is the same list in machine form, and `scripts/validate-contract.mjs`
executes it (from this directory: `node ../scripts/validate-contract.mjs <projectPath>`).

**The framing that makes the rest coherent:**

- **`CLAUDE.md` is an index with enforcement attributions, not a rulebook.** It exists to tell an
  agent *where* things live and *what is load-bearing*, then hand off to the file, hook, or skill
  that holds the detail. Prose that no hook, lint rule, agent, or reviewer enforces is decoration —
  it will drift, and agents will follow the drifted version confidently.
- **`## Core Invariants` is the one section every agent archetype obeys.** Architects, implementers,
  reviewers, and test authors all read it. Anything true only for one archetype belongs in that
  agent's definition or a skill, not here.
- **`.claude/guardrails.json` is the hooks' parameter surface.** The plugin ships the hook *logic*;
  the project supplies the *parameters* — what to typecheck, what to lint, what to deny, which
  seams are sealed. No guardrails file means every fleet-ops hook is inert in that project, which
  is a deliberate off switch, not a bug.
- **Deliberate deviations belong in `notes.inversions`.** A project that genuinely should use
  migrations, or genuinely has no test suite, records that in guardrails so the fleet auditor
  reports it as intentional rather than as drift. Silent divergence is the failure mode this
  contract exists to prevent.

**Tiers.** `full` applies to any maintained project. `light` — existence and drift checks only —
is for spikes, archives, and repos not on the delegation pipeline. The tier is read from
`~/.claude/fleet.json`, or forced with `--tier`.

**Exit codes.** `0` clean, `1` warnings only, `2` one or more violations. Violations are things that
break machinery; warnings are things that will rot.

---

## 1. `claude-md-exists` — full + light, violation

A root `CLAUDE.md`. Without it an agent starts every session by inferring the project from source
code, which is slow, expensive, and produces a different guess each time. This is the entry point
the whole contract hangs off; every other content check reads it.

## 2. `required-sections` — full + light, violation

Full tier requires `## Core Invariants`, `## Project Structure`, `## Definition of Done`, and
`## Commands`. Light tier requires only the first and last.

Fixed heading names are what make the file *addressable*: hooks, skills, and the audit can point at
"the Core Invariants section" and mean the same region in every repo, and an agent that has read one
project's CLAUDE.md can navigate another's without re-reading it whole. A trailing parenthetical on
the heading (`## Core Invariants (enforced by hooks + agents)`) is allowed — it annotates, it does
not rename.

The four sections answer the four questions an agent has on arrival: what must I never break, where
does code live, when am I done, and how do I run things.

## 3. `invariants-have-enforcers` — full, warning

Every top-level bullet under `## Core Invariants` ends with an italic attribution:

```
- **Money is integer minor units.** Convert only via `src/lib/currency.ts`. *(pre-guard hook + reviewer)*
```

The attribution is the point of the section. It converts a wish into a claim about the system: some
hook, lint rule, agent, or human gate actually catches violations. Writing the attribution forces
the question "what stops this from being broken?" at the moment the rule is authored — and if the
honest answer is "nothing", that is worth knowing before the rule is trusted. An unattributed
invariant is a rule nobody enforces, which is a rule that is already false somewhere in the repo.

Warning, not violation: some invariants are legitimately reviewer-only, and the fix is a wording
change, not a machinery change.

## 4. `guardrails-valid` — full, violation

`.claude/guardrails.json` must exist, parse, and structurally conform to
`schemas/guardrails.schema.json` (required keys, known keys only, correct types). The validator
checks this by hand against the schema file — no schema library, no npm dependency, so the validator
runs in any repo regardless of its `node_modules`.

Why a violation: the hooks read this file. A malformed or absent guardrails file means the pre-guard,
post-edit, and final-verify hooks silently do nothing — the project *looks* guarded and is not. That
is the most dangerous state in the system, and it is invisible without this check.

`contractVersion` is compared against `standards/CONTRACT_VERSION` (resolved from the validator's own
location, so a checked-out toolkit at any path works). A mismatch is a **warning**: the project is
pinned to an older, still-coherent contract and needs a migration pass, not an emergency.

## 5. `verify-commands-resolve` — full, warning

Each command in `verify.typecheck`, `verify.test`, `verify.e2e.command`, and `lint.*` must plausibly
resolve — an npm script that exists in `package.json`, a binary on `PATH`, a file on disk, or
`npx`/`node`.

A Definition of Done that points at a script someone renamed does not fail loudly; the hook reports
"command not found", an agent reads it as environmental noise, and the gate quietly stops gating.
Best-effort and warn-only by design: commands can legitimately depend on a shell, a container, or an
env var this check cannot see, and a false blocker on the verification gate would be worse than the
drift it catches.

## 6. `port-wiring` — full, warning

If `~/.claude/fleet.json` allocates ports to this project, `package.json`'s `dev` (and `start`, when
present) must pin `--port <dev>`, and any `playwright.config.*` must mention the e2e port.

Several projects run dev servers and E2E suites concurrently on one machine. Port allocation is only
real if it is wired into the scripts — an unpinned `next dev` takes whatever is free and collides
with whichever project started first, producing failures that look like application bugs. Skipped
silently when there is no fleet entry: a project not on the fleet has no allocation to violate.

## 7. `no-legacy-hook-wiring` — full, violation

`.claude/settings.json` must not wire hooks to `.claude/hooks/*.mjs`. Those per-project hook scripts
are superseded by the plugin's lifecycle hooks.

This is a violation because the failure is *double execution*, not absence: the plugin hook and the
legacy hook both fire, both lint, both run the suite, both may block. Wasted time is the mild
outcome; contradictory verdicts from two generations of the same guard is the bad one. Migration
means deleting the scripts and moving their parameters into `guardrails.json`.

Escape hatch: a genuinely bespoke hook the plugin cannot express keeps working if its first five
lines contain the marker `fleet-ops-template:`. The marker is a claim of deliberate ownership — it
says a human looked at this and decided the plugin does not cover it.

## 8. `no-skill-shadowing` — full, violation

No directory under `.claude/skills/` may take the name of a toolkit plugin skill (`plan-feature`,
`delegate-work`, `review-diff`, `instruction-audit`, `solution-loop`, `hotfix-triage`,
`test-discipline`, `issue-tracker`, `refactor`, `fleet-audit`, `new-project`).

Skill resolution across plugin and project scope is not something to leave ambiguous: at best the
project copy shadows the plugin's, freezing that project on a stale behavioural spec while the
plugin evolves; at worst two skills with the same name and diverging content compete for the same
trigger. Project-specific behaviour is welcome — under a project-specific name.

## 9. `no-stale-file-refs` — full + light, warning

Every in-repo path referenced from `CLAUDE.md` and `.claude/skills/*/SKILL.md` must resolve on disk.
The heuristic reads backtick-quoted tokens that contain an *internal* slash and an extension, or that
end in a slash; URLs, globs, and placeholders are ignored, and a token is only reported when its
first segment is a real top-level entry of the repo (so `docs/x.md` in a repo with no `docs/` is
skipped, not flagged — the check errs toward silence). Known limitation: paths inside fenced code blocks
and ASCII tree diagrams are deliberately skipped (matching them produced mass false positives), so a
structure tree that has drifted from disk is *not* caught here — the fleet-audit fuzzy scanners own
that staleness.

An index whose pointers are wrong is worse than no index. An agent told that the money helpers live
at a path that no longer exists does not stop — it searches, guesses, and sometimes recreates the
file somewhere new. This check is the cheapest possible defence against the single most common form
of instruction drift: the file moved, the doc did not.

## 10. `gitignore-stanza` — full + light, warning

`.gitignore` must handle `.claude/` deliberately — either the allowlist stanza (see
`templates/gitignore-stanza.txt`) or an explicit ignore of the whole directory. Under an allowlist
stanza, `.claude/guardrails.json` must be re-included, and `.claude/.state/` plus `.claude/*-allowed`
sentinels must stay ignored.

`.claude/` mixes three kinds of content: shared configuration that must be tracked (agents, skills,
settings, guardrails), machine-local state (`.state/`, local settings), and time-boxed capability
sentinels. Ignore the lot and the team loses its shared config; track the lot and transient state
plus, critically, *capability sentinels* land in commits — a committed sentinel is a permanently
open guard for every clone. The allowlist stanza is the only shape that gets all three right.

## 11. `no-stray-sentinels` — full, violation

No `.claude/*-allowed` files on disk. Sentinels are time-boxed capability tokens: a fresh one
authorises normally-denied edits for the rest of its TTL window (default 10 minutes) and is left in
place; a stale one is deleted on sight and never authorises. Size `ttlMinutes` accordingly — one
sentinel opens the guard for the whole window, not for a single edit. A sentinel found by this check
is therefore either inside a legitimate active window (transient — re-run after the TTL), left over
from a session that ended without expiry ever being checked, or hand-created as a standing
permission. The check exists because the last two are indistinguishable from the outside and the
third is precisely what the mechanism must make impossible.

## 12. `skills-registry-consistency` — full, warning

Every directory under `.claude/skills/` is mentioned somewhere in `CLAUDE.md`, and every
`.claude/skills/<name>` path named in `CLAUDE.md` exists.

Skills load on description match, but an agent orients from the index. A skill nobody lists is a
skill that fires by luck; a listed skill that does not exist is an instruction to load nothing. Both
directions of the check catch half of the same drift — one written and never registered, one
deleted and never de-registered.

## 13. `agent-name-collisions` — full, violation

No `.claude/agents/*.md` basename may collide with a toolkit plugin agent (`solution-architect`,
`backend-implementer`, `frontend-implementer`, `diff-reviewer`, `adversarial-critic`,
`test-engineer`, `security-auditor`).

Same reasoning as skill shadowing, with sharper consequences: delegation briefs name agents
explicitly, and the Definition of Done can require a *named* reviewer agent to have run. If a
project-local agent silently answers to a plugin agent's name, the gate is satisfied by something
other than what the gate meant, and nobody can tell from the transcript.

## 14. `skill-frontmatter-hygiene` — full, warning

Every project `SKILL.md` needs frontmatter `name` and `description`, and a body under 500 lines.

The description is the trigger — a skill without one is unreachable by matching and only ever loads
when named. The line cap is a proxy for a different failure: skills past a few hundred lines have
stopped being behavioural guidance and become reference documentation, which is better split into a
short skill that points at supporting files than loaded whole into every relevant context.

## 15. `issue-tracker-config` — full, warning

If `.claude/issue-tracker.json` exists it must parse and declare a `repo`. The validator never hits
the network — existence and shape only, so it stays fast, offline, and credential-free. A tracker
config without a repo produces issues filed into the void or, worse, into whatever repo the CLI
defaults to from the current directory.

---

## Deviating on purpose

If a check is wrong for a project, do not silence it by half-complying. Record the deviation:

```json
"notes": {
  "inversions": [
    "Migrations are the correct schema workflow here — this project ships to customers.",
    "No E2E suite: this is a library, verification is the unit suite."
  ]
}
```

The fleet auditor reads `notes.inversions` and reports those as intentional. A deviation stated in
one line is a decision; the same deviation left implicit is drift, and six months later nobody can
tell which one it was.
