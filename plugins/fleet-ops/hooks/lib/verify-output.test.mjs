// fleet-ops — tests for the verify gate's output summariser and commit detection.
// Run: node --test plugins/fleet-ops/hooks/lib/verify-output.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { envBreakage, summariseFailure, isGitCommit } from "./verify-output.mjs";
import { stripProseArgs } from "./strip.mjs";

// --- environment breakage ------------------------------------------------------------------

test("a missing package leads with the environment, and stays short", () => {
  const out =
    "Error: Cannot find package '@prisma/client/runtime/client' imported from src/generated/x.ts\n".repeat(40);
  const msg = summariseFailure("tests", out, ".claude/.state/last-test.log");
  assert.match(msg, /^\[fleet-ops:final-verify\] Likely environment/);
  assert.match(msg, /@prisma\/client\/runtime\/client/);
  assert.match(msg, /last-test\.log/);
  assert.ok(msg.length < 4000, `expected a short message, got ${msg.length} chars`);
});

test("vite's unresolved bare import and tsc's TS2307 count as the environment", () => {
  assert.equal(envBreakage('Error: Failed to resolve import "@prisma/client/runtime/client" from "a.ts".'), "@prisma/client/runtime/client");
  assert.equal(
    envBreakage("src/a.ts(1,1): error TS2307: Cannot find module 'next-auth' or its corresponding type declarations."),
    "next-auth",
  );
});

test("project-local specifiers are code bugs, not the environment", () => {
  for (const spec of ["./missing", "../x", "/abs/x", "F:/x/y", "@/lib/budgetz", "~/x", "#internal"]) {
    assert.equal(envBreakage(`src/a.ts(1,1): error TS2307: Cannot find module '${spec}'.`), null, spec);
  }
});

test("the message quoted inside an assertion diff is not the environment", () => {
  const out = [
    " FAIL  src/loader.test.ts > reports a missing module",
    "AssertionError: expected 'x' to be 'Error: Cannot find module \\'left-pad\\''",
    "- Expected: \"Error: Cannot find module 'left-pad'\"",
    " Test Files  1 failed (1)",
  ].join("\n");
  assert.equal(envBreakage(out), null);
  assert.match(summariseFailure("tests", out), /FAIL {2}src\/loader\.test\.ts/);
});

test("an env verdict still shows the real errors beside it", () => {
  const out = [
    "src/a.ts(1,1): error TS2307: Cannot find module 'next-auth'.",
    "src/b.ts(9,3): error TS2322: Type 'string' is not assignable to type 'number'.",
  ].join("\n");
  const msg = summariseFailure("typecheck", out);
  assert.match(msg, /Likely environment/);
  assert.match(msg, /2 type error\(s\)/);
  assert.match(msg, /src\/b\.ts\(9,3\)/);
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

test("vitest's in-file × marks are listed too", () => {
  const out = ["   × adds 1ms", "      Tests  1 failed | 3 passed (4)"].join("\n");
  const msg = summariseFailure("tests", out);
  assert.match(msg, /× adds/);
  assert.match(msg, /Tests {2}1 failed/);
});

test("unrecognised output falls back to a short tail", () => {
  const msg = summariseFailure("tests", "x".repeat(20000));
  assert.ok(msg.length < 3200);
  assert.match(msg, /truncated/);
});

// --- git commit detection (on the stripped command, as pre-guard sees it) ----------------------

const commits = (cmd) => isGitCommit(stripProseArgs(cmd));

test("recognises git commit forms", () => {
  for (const cmd of [
    "git commit -m msg",
    'git commit -m "fix: the git log thing"',
    "git add . && git commit -F msg.txt",
    "git -c core.hooksPath=x commit",
    'git -c user.name="A B" commit -m x',
    "git -C dir commit",
    'git -C "F:/x y" commit',
    "git --no-pager commit",
    "cd repo; git commit --amend",
    "GIT_AUTHOR_NAME=x git commit -m y",
  ]) {
    assert.equal(commits(cmd), true, cmd);
  }
});

test("ignores commands that only look like a commit", () => {
  for (const cmd of [
    "git commit-tree abc",
    "git log --oneline",
    'git log --grep "git commit"',
    "echo commit",
    "echo git commit",
    'grep "then git commit" notes.md',
    "gitcommit",
    "git show HEAD",
  ]) {
    assert.equal(commits(cmd), false, cmd);
  }
});
