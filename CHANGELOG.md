# Changelog

## eng-core

### 0.2.3
- **`hotfix-triage` and `refactor` were dead on arrival** — a `: ` (colon-space) inside an unquoted YAML plain scalar is illegal, and Claude Code responds by loading the skill with *empty metadata* rather than erroring: every frontmatter field is silently dropped. Both skills vanished from the listing the model matches against, so neither could ever trigger, and `refactor`'s `disable-model-invocation: true` was dropped too — it was never deliberately manual, just broken. Fixed by replacing the offending colons with em dashes and quoting `argument-hint`.
- All seven agent descriptions now open with **"Use proactively…"**, the documented lever for encouraging automatic delegation. Scope, routing, and the `Do NOT use…` clauses are unchanged.
- New `scripts/validate-frontmatter.mjs`, wired into CI: parses every skill/agent frontmatter block, asserts `name` + `description`, and enforces the 1,536-char `description` + `when_to_use` listing budget. CI previously validated the JSON manifests only, which is why three broken components shipped undetected.

### 0.2.2
- Self-audit fixes: `gh issue comment` example used a nonexistent `-c` flag (now `--body`); `ESCALATION.md` header updated for its plugin-root location (moved in 0.2.1) and now pointed at from the authoring standards; `instruction-audit` §2 inventory now includes plugin-layout instruction files (`plugins/*/skills|agents|hooks`, manifests, standards).

### 0.2.1
- Moved `_ESCALATION.md` out of `agents/` to the plugin root as `ESCALATION.md` — plugin agent directories load underscore-prefixed files as real agents.

### 0.2.0
- New judgment workflows: `solution-loop` (iterative investigate → propose → adversarial-critique → user checkpoint), `hotfix-triage` (production incidents: contain → failing-test repro → minimal safe fix → non-lossy debt deferral), `test-discipline` (portable testing doctrine + TDD workflow reference), `issue-tracker` (assess-first gate, config-driven via `.claude/issue-tracker.json`, three degradation modes), `refactor` (manual `/eng-core:refactor`: characterisation gate, grep-enumerated sweep, instruction-stack verification).

### 0.1.0
- Initial release: `plan-feature`, `delegate-work`, `review-diff`, `instruction-audit` skills; seven agent archetypes (`solution-architect`, `backend-implementer`, `frontend-implementer`, `diff-reviewer`, `adversarial-critic`, `test-engineer`, `security-auditor`).

## fleet-ops

### 0.3.0
- **The verify gate no longer re-runs on unchanged work.** `final-verify` caches a GREEN typecheck + test run against the change state (HEAD, diff, untracked file contents, lockfile, verify config) and skips both on a Stop where none of those moved. Previously every Stop with a dirty source file re-ran the full suite, including read-only turns: ~76s each on a ~7k-test project. Only a run that actually executed and passed is cached; a red or unspawnable step always re-runs.
- **Failures are summarised, not dumped.** Type errors come back as a count plus the first 15; test failures as the failing files plus totals. A missing *package* (a runtime `Error: Cannot find package/module`, vite's unresolved bare import, or tsc's TS2307 on a non-local specifier) adds a leading line naming the likely environment cause, above the same capped errors. Relative, absolute and alias (`@/`, `~/`, `#`) specifiers never count, nor does the message quoted inside an assertion. The full output is saved to `.claude/.state/last-typecheck.log` / `last-test.log`. Previously up to 12,000 chars of tail went back to the model on every blocked Stop.
- **Reviewer gate moves to commit time by default.** New `verify.reviewerTrigger`: `"commit"` (default) demands the reviewer on the first `git commit` of each distinct *branch* state (diff vs the default branch's merge-base), so a series of logical commits needs one review and mid-task turns are never interrupted. `"stop"` keeps the pre-0.3.0 behaviour. Behaviour change for every project with `verify.reviewerAgent` — set `"stop"` to opt out.
- The verify cache key and the commit-time reviewer hash include untracked files' contents, not just their names, so editing a new file can't serve a stale pass or review. (The `"stop"` reviewer keeps its old names-only hash, unchanged.)
- The commit gate fails open: it denies only when its marker was actually written, so an unwritable `.claude/.state` can never block every commit.
- New runnable oracles: `hooks/lib/verify-output.test.mjs` and `hooks/lib/config.test.mjs` (throwaway git repo; pins the cache key inputs and that splitting work across commits keeps the branch hash) — `node --test plugins/fleet-ops/hooks/lib/*.test.mjs`.

### 0.2.2
- Self-audit fixes: sentinel lifetime correctly documented (a fresh sentinel authorises for its whole TTL window and is left in place; only stale ones are deleted); `no-stale-file-refs` heuristic's conservatism fully documented (internal-slash + real-first-segment filters); `.claude/skills/*` glob notation corrected (the walk is one level, not recursive); dropped the unshipped `privileged-artifact-guardian` from the reserved agent names; `new-project` §1/§3 now describe the findings a fresh scaffold actually produces (and warn about the template's EXAMPLE invariant bullet).
- `pre-guard` no longer blocks a command for merely *naming* a denied phrase. `denyBash` patterns are now tested against a stripped view of the command (`hooks/lib/strip.mjs`): inside a segment whose head program is a known prose carrier (`git`, `gh`), the contents of quoted arguments and heredoc bodies are blanked before matching. Every other head is left untouched, so `bash -c "…"`, `npm run …`, `npx …`, and anything after `&&` still match. Fail-open: any internal error falls back to matching the original string. Runnable oracle at `hooks/lib/strip.test.mjs` (`node --test`).
- `no-stale-file-refs`: documented the known limitation that paths inside fenced code blocks and ASCII tree diagrams are deliberately skipped, so structure-tree staleness is not detected by the contract check — the fleet-audit fuzzy scanners own it. Behaviour unchanged.

### 0.2.1
- `{file}` lint substitution accepts both quoted (`"{file}"`) and bare authoring styles without double-quoting the path.

### 0.2.0
- `/fleet-ops:fleet-audit` (manual): deterministic contract pass + delegated fuzzy scanners + adjudicated fix bundles; honours `notes.inversions`. `/fleet-ops:new-project` (manual): hybrid scaffold + interview, brownfield `--adopt` mode. `scripts/fleet.mjs` (registry CLI, next-free-block allocation, 6000 skipped). `scripts/board-status.mjs` generalised (reads `.claude/issue-tracker.json`).

### 0.1.0
- Guardrails schema (`schemas/guardrails.schema.json`) — the per-project parameter surface at `.claude/guardrails.json`.
- Four lifecycle hooks shipped in-plugin (hookify pattern): `pre-guard` (deny tables, sentinel capability tokens, content-inspecting seam guards), `post-edit` (lint-changed-file), `final-verify` (typecheck/test + change-state-hash reviewer gate), `shadow-state-guard` (opt-in). Config-gated (absent `guardrails.json` ⇒ inert), fail-open, `FLEET_OPS_HOOKS=0` kill-switch.
- Project contract v1.0.0: 15 checks, full/light tiers, prose contract, scaffolding templates, `scripts/validate-contract.mjs` (`--json`, exit 0/1/2).
