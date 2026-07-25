// fleet-ops — tests for prose-carrier stripping of denyBash matching.
// Run: node --test plugins/fleet-ops/hooks/lib/strip.test.mjs
// Deliberately NOT wired into CI: the toolkit has no test runner: this is a runnable oracle for
// the one piece of hook logic with real false-positive history.

import test from "node:test";
import assert from "node:assert/strict";
import { stripProseArgs } from "./strip.mjs";

// The pattern shipped in the real guardrails tables, plus the two other live ones.
const MIGRATE_RESET = "prisma\\s+migrate\\s+(reset|dev)";
const FORCE_PUSH = "git\\s+push\\s+.*--force";
const DB_MIGRATE = "npm\\s+run\\s+db:migrate";

/** Exactly what pre-guard.mjs does: compile case-insensitively, test the STRIPPED view. */
const blocked = (cmd, pattern) => new RegExp(pattern, "i").test(stripProseArgs(cmd));

// --- false positives the fix exists to kill -------------------------------------------------

test("1. git commit message merely naming a denied phrase is NOT blocked", () => {
  assert.equal(blocked('git commit -m "docs: removed prisma migrate reset"', MIGRATE_RESET), false);
});

test("2. gh pr body merely naming a denied phrase is NOT blocked", () => {
  assert.equal(
    blocked('gh pr create --title x --body "mentions prisma migrate reset"', MIGRATE_RESET),
    false,
  );
});

// --- real executions that must still be caught ------------------------------------------------

test("3. a bare execution is blocked", () => {
  assert.equal(blocked("prisma migrate reset", MIGRATE_RESET), true);
});

test("4. an execution smuggled through bash -c is blocked (head is not a prose carrier)", () => {
  assert.equal(blocked('bash -c "prisma migrate reset"', MIGRATE_RESET), true);
});

test("5. a second segment after && is blocked even when segment 1 is a git prose carrier", () => {
  assert.equal(blocked('git commit -m "safe" && prisma migrate reset', MIGRATE_RESET), true);
});

test("6. npx indirection is blocked", () => {
  assert.equal(blocked("npx prisma migrate reset --force", MIGRATE_RESET), true);
});

test("7. git push --force is blocked — head is git, but the phrase is OUTSIDE the quotes", () => {
  assert.equal(blocked("git push --force", FORCE_PUSH), true);
  assert.equal(
    blocked('git push --force-with-lease origin main -m "x"', FORCE_PUSH),
    true,
  );
  // …and describing it in a message still is not.
  assert.equal(blocked('git commit -m "note: git push --force is denied"', FORCE_PUSH), false);
});

test("8. escaped quotes inside a git -m string neither block nor crash", () => {
  const cmd = 'git commit -m "he said \\"prisma migrate reset\\" and we removed it"';
  assert.doesNotThrow(() => stripProseArgs(cmd));
  assert.equal(blocked(cmd, MIGRATE_RESET), false);
});

// --- further indirection / shape coverage -----------------------------------------------------

test("9. npm run script indirection is blocked", () => {
  assert.equal(blocked("npm run db:migrate", DB_MIGRATE), true);
  assert.equal(blocked('git commit -m "drop npm run db:migrate"', DB_MIGRATE), false);
});

test("10. single-quoted git message is stripped too", () => {
  assert.equal(blocked("git commit -m 'chore: prisma migrate reset removal'", MIGRATE_RESET), false);
});

test("11. an apostrophe inside a double-quoted message does not derail the scan", () => {
  assert.equal(blocked(`git commit -m "don't run prisma migrate reset"`, MIGRATE_RESET), false);
  assert.equal(
    blocked(`git commit -m "don't" && npx prisma migrate reset`, MIGRATE_RESET),
    true,
  );
});

test("12. a heredoc body handed to git is stripped; one handed to bash is not", () => {
  const gitHeredoc = "git commit -F- <<'EOF'\nchore: removed prisma migrate reset\nEOF";
  assert.equal(blocked(gitHeredoc, MIGRATE_RESET), false);

  const bashHeredoc = "bash <<'EOF'\nprisma migrate reset\nEOF";
  assert.equal(blocked(bashHeredoc, MIGRATE_RESET), true);
});

test("13. a prose carrier does not launder a later segment inside its own quotes", () => {
  // Anything outside the quotes of a git/gh segment is untouched.
  assert.equal(blocked('gh pr create --body "x" ; prisma migrate reset', MIGRATE_RESET), true);
  assert.equal(blocked('gh pr create --body "x" | prisma migrate reset', MIGRATE_RESET), true);
});

test("14. head normalisation: paths, .exe, and env-var prefixes still resolve to git", () => {
  assert.equal(blocked('/usr/bin/git commit -m "prisma migrate reset"', MIGRATE_RESET), false);
  assert.equal(blocked('GIT_EDITOR=true git commit -m "prisma migrate reset"', MIGRATE_RESET), false);
});

test("15. an unterminated quote falls back to matching the original (errs toward blocking)", () => {
  assert.equal(blocked('git commit -m "prisma migrate reset', MIGRATE_RESET), true);
});

test("16. stripping never lengthens or reorders the command", () => {
  const cmd = 'git commit -m "abc" && echo ok';
  const out = stripProseArgs(cmd);
  assert.equal(out.length, cmd.length);
  assert.equal(out, 'git commit -m "   " && echo ok');
});

test("17. non-string / empty input is safe", () => {
  assert.equal(stripProseArgs(undefined), "");
  assert.equal(stripProseArgs(""), "");
  assert.equal(stripProseArgs("git status"), "git status");
});
