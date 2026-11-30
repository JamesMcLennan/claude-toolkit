// fleet-ops — tests for the verify gate's output summariser and commit detection.
// Run: node --test plugins/fleet-ops/hooks/lib/verify-output.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { envBreakage, summariseFailure, isGitCommit } from "./verify-output.mjs";

// --- environment breakage ------------------------------------------------------------------

test("a missing package is reported as the environment, in one line", () => {
  const out =
    "Error: Cannot find package '@prisma/client/runtime/client' imported from src/generated/x.ts\n".repeat(40);
  const msg = summariseFailure("tests", out, ".claude/.state/last-test.log");
  assert.match(msg, /dependencies look broken/);
  assert.match(msg, /@prisma\/client\/runtime\/client/);
  assert.match(msg, /last-test\.log/);
  assert.ok(msg.length < 500, `expected a short message, got ${msg.length} chars`);
});

test("tsc's own missing-module error counts as the environment", () => {
  assert.equal(
    envBreakage("src/a.ts(1,1): error TS2307: Cannot find module 'next-auth' or its corresponding type declarations."),
    "next-auth",
  );
});

test("a relative import that doesn't resolve is a code bug, not the environment", () => {
  assert.equal(envBreakage("Failed to resolve import \"./missing\" from \"src/a.ts\""), null);
});

// --- real failures ---------------------------------------------------------------------------

test("tsc errors are counted and capped at 15 lines", () => {
  const out = Array.from({ length: 40 }, (_, i) => `src/f${i}.ts(1,1): error TS2339: Property 'x' does not exist.`).join("\n");
  const msg = summariseFailure("typecheck", out);
  assert.match(msg, /40 type error\(s\)/);
  assert.match(msg, /src\/f14\.ts/);
  assert.doesNotMatch(msg, /src\/f15\.ts/);
  assert.match(msg, /and 25 more/);
});

test("vitest failures list the failing files plus the totals", () => {
  const out = [
    " FAIL  src/a.test.ts > adds",
    "AssertionError: expected 1 to be 2",
    " FAIL  src/b.test.ts > subtracts",
    " Test Files  2 failed | 10 passed (12)",
    "      Tests  2 failed | 99 passed (101)",
  ].join("\n");
  const msg = summariseFailure("tests", out);
  assert.match(msg, /FAIL {2}src\/a\.test\.ts/);
  assert.match(msg, /FAIL {2}src\/b\.test\.ts/);
  assert.match(msg, /Test Files {2}2 failed/);
});

test("unrecognised output falls back to a short tail", () => {
  const msg = summariseFailure("tests", "x".repeat(20000));
  assert.ok(msg.length < 3200);
  assert.match(msg, /truncated/);
});

// --- git commit detection --------------------------------------------------------------------

test("recognises git commit forms", () => {
  for (const cmd of [
    "git commit -m msg",
    "git add . && git commit -F msg.txt",
    "git -c core.hooksPath=x commit",
    "cd repo; git commit --amend",
  ]) {
    assert.equal(isGitCommit(cmd), true, cmd);
  }
});

test("ignores commands that only look like a commit", () => {
  for (const cmd of ["git commit-tree abc", "git log --oneline", "echo commit", "gitcommit", "git show HEAD"]) {
    assert.equal(isGitCommit(cmd), false, cmd);
  }
});
