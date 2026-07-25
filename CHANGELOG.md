# Changelog

## eng-core

### 0.2.0
- New judgment workflows: `solution-loop` (iterative investigate → propose → adversarial-critique → user checkpoint), `hotfix-triage` (production incidents: contain → failing-test repro → minimal safe fix → non-lossy debt deferral), `test-discipline` (portable testing doctrine + TDD workflow reference), `issue-tracker` (assess-first gate, config-driven via `.claude/issue-tracker.json`, three degradation modes), `refactor` (manual `/refactor`: characterisation gate, grep-enumerated sweep, instruction-stack verification).

### 0.1.0
- Initial release: `plan-feature`, `delegate-work`, `review-diff`, `instruction-audit` skills; seven agent archetypes (`solution-architect`, `backend-implementer`, `frontend-implementer`, `diff-reviewer`, `adversarial-critic`, `test-engineer`, `security-auditor`).

## fleet-ops

### 0.1.0
- Guardrails schema (`schemas/guardrails.schema.json`) — the per-project parameter surface at `.claude/guardrails.json`.
- Four lifecycle hooks shipped in-plugin (hookify pattern): `pre-guard` (deny tables, sentinel capability tokens, content-inspecting seam guards), `post-edit` (lint-changed-file), `final-verify` (typecheck/test + change-state-hash reviewer gate), `shadow-state-guard` (opt-in). Config-gated (absent `guardrails.json` ⇒ inert), fail-open, `FLEET_OPS_HOOKS=0` kill-switch.
- Project contract v1.0.0: 15 checks, full/light tiers, prose contract, scaffolding templates, `scripts/validate-contract.mjs` (`--json`, exit 0/1/2).
