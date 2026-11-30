#!/usr/bin/env node
// fleet-ops Stop hook: the project's Definition of Done. When a matching source file changed in
// the working tree, run `verify.typecheck` then `verify.test` (blocking), then — only when
// `verify.reviewerTrigger` is "stop" — demand one `verify.reviewerAgent` pass per distinct
// change-state. With the default trigger ("commit") the reviewer gate lives in pre-guard.mjs and
// fires on `git commit` instead. Never runs `verify.e2e` — expensive suites are human-approved only.
// No guardrails.json => this hook does nothing at all (exit 0).
// Exit 2 => stderr -> agent (the turn cannot end yet); every failure path exits 0.

import process from "node:process";
import {
  gateOrExit,
  readPayload,
  globToRegExp,
  run,
  workingTreeChanges,
  changeStateHash,
  verifyCacheExtra,
  readMarker,
  writeMarker,
  saveLog,
} from "./lib/config.mjs";
import { summariseFailure } from "./lib/verify-output.mjs";

const cfg = gateOrExit();

const REVIEWED = "reviewed";
const VERIFIED = "verified";
const DEFAULT_SOURCE_GLOBS = ["**/*.ts", "**/*.tsx"];

const blockWith = (message) => {
  process.stderr.write(message);
  process.exit(2);
};

/**
 * Run one verify step; on failure block with a short summary and keep the full log on disk.
 * Returns true only when the step actually ran and passed (or isn't configured): a command that
 * could not be spawned fails OPEN (no block) but must never be cached as a pass.
 */
function runStep(label, cmd, logName) {
  if (!cmd) return true;
  const r = run(cmd);
  if (r.ok) return true;
  if (r.spawnFailed) return false;
  blockWith(summariseFailure(label, r.out, saveLog(logName, r.out)));
}

readPayload((payload) => {
  // Loop-guard: don't re-fire on our own continuation.
  if (payload.stop_hook_active) return;

  const verify = cfg.verify ?? {};
  const stopReviewer = verify.reviewerAgent && verify.reviewerTrigger === "stop";
  if (!verify.typecheck && !verify.test && !stopReviewer) return;

  // Cheap skip: an idle or docs-only turn pays nothing.
  const { files, untracked } = workingTreeChanges();
  const globs = (Array.isArray(cfg.sourceGlobs) && cfg.sourceGlobs.length
    ? cfg.sourceGlobs
    : DEFAULT_SOURCE_GLOBS
  )
    .map(globToRegExp)
    .filter(Boolean);
  if (!files.some((f) => globs.some((re) => re.test(f)))) return;

  // Cache: a turn that changed nothing since the last GREEN run (same diff, same lockfile, same
  // verify commands) skips typecheck + tests. Only a pass is cached, so a red state — including a
  // broken environment someone has since repaired — always re-runs.
  const verifiedKey = changeStateHash(untracked, verifyCacheExtra(verify, untracked));
  if (readMarker(VERIFIED) !== verifiedKey) {
    const typed = runStep("typecheck", verify.typecheck, "last-typecheck.log");
    const tested = runStep("tests", verify.test, "last-test.log");
    if (typed && tested) writeMarker(VERIFIED, verifiedKey);
  }

  // Reviewer gate at Stop — opt-in via reviewerTrigger "stop"; once per distinct change-state.
  if (!stopReviewer) return;
  const hash = changeStateHash(untracked);
  if (readMarker(REVIEWED) === hash) return; // already reviewed at this exact state

  // Stamp BEFORE blocking: the gate must fire exactly once per change-state, so if the agent
  // finishes without further edits the next Stop sees the same hash and lets the turn end.
  writeMarker(REVIEWED, hash);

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
