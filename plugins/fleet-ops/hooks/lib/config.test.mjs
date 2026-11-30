// fleet-ops — tests for the verify cache key and the commit gate's branch hash, in a throwaway repo.
// Run: node --test plugins/fleet-ops/hooks/lib/config.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execSync } from "node:child_process";
import { branchStateHash, changeStateHash, verifyCacheExtra, workingTreeChanges } from "./config.mjs";

const git = (cmd) => execSync(`git ${cmd}`, { stdio: "pipe" }).toString();

function inTempRepo(fn) {
  const prev = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-ops-"));
  try {
    process.chdir(dir);
    git("init -q -b main");
    git("config user.email t@example.invalid");
    git("config user.name t");
    git("config core.autocrlf false");
    fs.writeFileSync("a.ts", "export const a = 1\n");
    fs.writeFileSync("package-lock.json", "{}\n");
    git("add -A");
    git("commit -q -m base");
    // Stand in for a fetched default branch.
    git("update-ref refs/remotes/origin/main HEAD");
    git("checkout -q -b feat");
    fn();
  } finally {
    process.chdir(prev);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const verifyKey = (verify = { test: "npm test" }) => {
  const { untracked } = workingTreeChanges();
  return changeStateHash(untracked, verifyCacheExtra(verify, untracked));
};

test("verify key: stable when nothing moved, changes with each input that can flip a result", () => {
  inTempRepo(() => {
    fs.writeFileSync("new.ts", "export const n = 1\n");
    const k = verifyKey();
    assert.equal(verifyKey(), k, "same state, same key");

    fs.writeFileSync("new.ts", "export const n = 2\n");
    const afterUntrackedEdit = verifyKey();
    assert.notEqual(afterUntrackedEdit, k, "untracked CONTENT edit");

    fs.writeFileSync("package-lock.json", '{"x":1}\n');
    const afterLock = verifyKey();
    assert.notEqual(afterLock, afterUntrackedEdit, "lockfile change");

    assert.notEqual(verifyKey({ test: "npm run test:all" }), afterLock, "verify command change");

    git("add package-lock.json");
    git("commit -q -m lock");
    assert.notEqual(verifyKey(), afterLock, "HEAD moved under the same dirty diff");
  });
});

test("branch hash: unchanged when the same work is split across commits", () => {
  inTempRepo(() => {
    fs.writeFileSync("a.ts", "export const a = 2\n");
    fs.writeFileSync("b.ts", "export const b = 1\n");
    git("add a.ts b.ts");
    const before = branchStateHash(workingTreeChanges().untracked);

    git("commit -q -m part1 -- a.ts");
    assert.equal(branchStateHash(workingTreeChanges().untracked), before, "after first commit");
    git("commit -q -m part2 -- b.ts");
    assert.equal(branchStateHash(workingTreeChanges().untracked), before, "after second commit");

    fs.writeFileSync("b.ts", "export const b = 2\n");
    assert.notEqual(branchStateHash(workingTreeChanges().untracked), before, "real further change");
  });
});
