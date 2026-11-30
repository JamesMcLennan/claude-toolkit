#!/usr/bin/env node
// fleet-ops PreToolUse guard (Bash|Edit|Write|MultiEdit).
// Blocks the commands, paths, and content seams declared in `.claude/guardrails.json`:
// denyBash (regex on the command), denyEdit (regex on the repo-relative path, optionally
// unlocked by a time-boxed sentinel), and seamGuards (regex on the CONTENT being written).
// No guardrails.json in the project cwd => this hook does nothing at all (exit 0).
// Exit 2 => denied, stderr -> agent. Every other outcome exits 0.

import process from "node:process";
import fs from "node:fs";
import path from "node:path";
import {
  gateOrExit,
  readPayload,
  toRepoRelative,
  underPrefix,
  safeRegExp,
  workingTreeChanges,
  branchStateHash,
  readMarker,
  writeMarker,
} from "./lib/config.mjs";
import { stripProseArgs } from "./lib/strip.mjs";
import { isGitCommit } from "./lib/verify-output.mjs";

const cfg = gateOrExit();

const deny = (reason) => {
  process.stderr.write(`[fleet-ops:pre-guard] BLOCKED: ${reason}`);
  process.exit(2);
};

// Paths are matched case-insensitively: the fleets' filesystems (Windows, macOS) are
// case-insensitive, so `SRC/Generated/x.ts` is the same file as `src/generated/x.ts` and must not
// dodge a deny rule. Content patterns are matched case-SENSITIVELY — source code is, and a
// case-blind `new SomeClient` rule would false-positive on a `someClient` local.
const PATH_FLAGS = "i";

// A `sentinel` turns a deny entry into a time-boxed capability token instead of an identity check:
// Claude Code hook payloads carry no reliable subagent id, so "is the right agent doing this?"
// cannot be answered. Instead the orchestrator creates `.claude/<sentinel>` immediately before
// routing the change through the owning agent. A FRESH marker authorises the edit and is left in
// place for the rest of the burst; a STALE one is unlinked on sight so it can never authorise
// later — the guard cannot be left silently open.
function sentinelAuthorises(name, ttlMinutes) {
  const ttlMs = (typeof ttlMinutes === "number" && ttlMinutes > 0 ? ttlMinutes : 10) * 60 * 1000;
  const file = path.join(process.cwd(), ".claude", name);
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return false; // no marker -> not authorised
  }
  if (Date.now() - stat.mtimeMs > ttlMs) {
    try {
      fs.unlinkSync(file); // stale -> consume it
    } catch {
      /* best effort */
    }
    return false;
  }
  return true;
}

// Tool payloads carry the text being written (Write: `content`; Edit: `new_string`;
// MultiEdit: `edits[].new_string`), so a seam guard can inspect content, not just the path.
function changedContent(toolName, input) {
  if (toolName === "Write") return String(input.content ?? "");
  if (toolName === "Edit") return String(input.new_string ?? "");
  if (toolName === "MultiEdit") {
    return (Array.isArray(input.edits) ? input.edits : [])
      .map((e) => String(e?.new_string ?? ""))
      .join("\n");
  }
  return "";
}

readPayload((payload) => {
  const toolName = String(payload.tool_name ?? "");
  const input = payload.tool_input ?? {};
  if (typeof input !== "object" || input === null) return;

  // --- Bash: denied command patterns --------------------------------------
  if (toolName === "Bash") {
    // Patterns are tested against the STRIPPED view, not the raw command: inside a `git`/`gh`
    // segment the contents of quoted args (and heredoc bodies) are blanked, so writing ABOUT a
    // denied phrase in a commit message or PR body no longer trips the guard, while every real
    // execution — including `bash -c "…"`, `npm run …`, and anything after `&&` — still does.
    // `stripProseArgs` returns the original command on any internal failure (fail-open to the
    // previous behaviour), so a bug in the stripper can only over-block, never under-block.
    const cmd = stripProseArgs(String(input.command ?? ""));
    for (const entry of cfg.denyBash ?? []) {
      const re = safeRegExp(entry.pattern, "i");
      if (re && re.test(cmd)) deny(entry.reason);
    }

    // --- reviewer gate at commit time (verify.reviewerTrigger "commit", the default) ---------
    // One review per distinct BRANCH state, so a series of logical commits made from the same
    // reviewed work passes after a single review, and mid-task turns are never interrupted.
    // Stamped before denying (same contract as the Stop gate): the retried commit goes through.
    const verify = cfg.verify ?? {};
    if (verify.reviewerAgent && (verify.reviewerTrigger ?? "commit") === "commit" && isGitCommit(cmd)) {
      const hash = branchStateHash(workingTreeChanges().untracked);
      // Deny only when the stamp sticks: an unwritable state dir would otherwise block every commit.
      if (readMarker("reviewed") !== hash && writeMarker("reviewed", hash) && readMarker("reviewed") === hash) {
        process.stderr.write(
          `[fleet-ops:pre-guard] Before the first commit of this change, invoke the ` +
            `\`${verify.reviewerAgent}\` agent on the branch diff as a read-only review, route any ` +
            "findings back to the owning agent to fix or explicitly defer, then retry the commit.",
        );
        process.exit(2);
      }
    }
    return;
  }

  if (!["Edit", "Write", "MultiEdit"].includes(toolName)) return;

  const rel = toRepoRelative(String(input.file_path ?? ""));
  if (!rel) return;

  // --- denied paths (allowPattern exempts; sentinel time-boxes) -----------
  for (const entry of cfg.denyEdit ?? []) {
    const allow = entry.allowPattern ? safeRegExp(entry.allowPattern, PATH_FLAGS) : null;
    if (allow && allow.test(rel)) continue;
    const re = safeRegExp(entry.pattern, PATH_FLAGS);
    if (!re || !re.test(rel)) continue;
    if (entry.sentinel && sentinelAuthorises(entry.sentinel, entry.ttlMinutes)) continue;
    deny(entry.sentinel ? `${entry.reason} (authorise by creating .claude/${entry.sentinel} first)` : entry.reason);
  }

  // --- seam guards: inspect the content being written ----------------------
  const content = changedContent(toolName, input);
  if (!content) return;

  for (const guard of cfg.seamGuards ?? []) {
    const exempt = guard.exemptPattern ? safeRegExp(guard.exemptPattern, PATH_FLAGS) : null;
    if (exempt && exempt.test(rel)) continue;
    if ((guard.allowedPaths ?? []).some((p) => underPrefix(rel, p))) continue;

    const contentRe = safeRegExp(guard.contentPattern);
    if (!contentRe || !contentRe.test(content)) continue;
    if (guard.requires) {
      const requiresRe = safeRegExp(guard.requires);
      if (!requiresRe || !requiresRe.test(content)) continue; // both must match
    }
    deny(`${rel} violates the "${guard.name}" seam. ${guard.reason}`);
  }
});
