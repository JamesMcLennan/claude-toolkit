#!/usr/bin/env node
// fleet-ops Stop hook: the project's Definition of Done. When a matching source file changed in
// the working tree, run `verify.typecheck` then `verify.test` (blocking, with output), then demand
// one `verify.reviewerAgent` pass per distinct change-state. Never runs `verify.e2e` — expensive
// suites are human-approved only. No guardrails.json => this hook does nothing at all (exit 0).
// Exit 2 => stderr -> agent (the turn cannot end yet); every failure path exits 0.

import process from "node:process";
import {
  gateOrExit,
  readPayload,
  globToRegExp,
  run,
  tail,
  workingTreeChanges,
  changeStateHash,
  readMarker,
  writeMarker,
} from "./lib/config.mjs";

const cfg = gateOrExit();

const MARKER = "reviewed";
const DEFAULT_SOURCE_GLOBS = ["**/*.ts", "**/*.tsx"];

const blockWith = (message) => {
  process.stderr.write(message);
  process.exit(2);
};

readPayload((payload) => {
  // Loop-guard: don't re-fire on our own continuation.
  if (payload.stop_hook_active) return;

  const verify = cfg.verify ?? {};
  if (!verify.typecheck && !verify.test && !verify.reviewerAgent) return;

  // Cheap skip: an idle or docs-only turn pays nothing.
  const { files, untracked } = workingTreeChanges();
  const globs = (Array.isArray(cfg.sourceGlobs) && cfg.sourceGlobs.length
    ? cfg.sourceGlobs
    : DEFAULT_SOURCE_GLOBS
  )
    .map(globToRegExp)
    .filter(Boolean);
  if (!files.some((f) => globs.some((re) => re.test(f)))) return;

  // 1. Typecheck (blocking).
  if (verify.typecheck) {
    const r = run(verify.typecheck);
    if (!r.spawnFailed && !r.ok)
      blockWith(`[fleet-ops:final-verify] typecheck failed — fix before finishing:\n\n${tail(r.out)}`);
  }

  // 2. Unit/integration suite (blocking). Never the E2E suite.
  if (verify.test) {
    const r = run(verify.test);
    if (!r.spawnFailed && !r.ok)
      blockWith(`[fleet-ops:final-verify] tests failed — fix before finishing:\n\n${tail(r.out)}`);
  }

  // 3. Reviewer gate — once per distinct change-state (loop-safe).
  if (!verify.reviewerAgent) return;
  const hash = changeStateHash(untracked);
  if (readMarker(MARKER) === hash) return; // already reviewed at this exact state

  // Stamp BEFORE blocking: the gate must fire exactly once per change-state, so if the agent
  // finishes without further edits the next Stop sees the same hash and lets the turn end.
  writeMarker(MARKER, hash);

  let message =
    `[fleet-ops:final-verify] verification is GREEN. FINAL STEP: invoke the \`${verify.reviewerAgent}\` ` +
    "agent on this diff as a read-only review, route any findings back to the owning agent to fix " +
    "or explicitly defer, then finish.";
  const e2e = verify.e2e;
  if (e2e && e2e.auto === false) {
    message +=
      `\nE2E is never auto-run${e2e.reason ? ` (${e2e.reason})` : ""} — recommend the human run ` +
      `\`${e2e.command}\` when the change warrants it.`;
  }
  blockWith(message);
});
