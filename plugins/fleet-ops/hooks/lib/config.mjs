// fleet-ops hooks — config loader + shared helpers.
//
// Every fleet-ops hook is parameterised EXCLUSIVELY by `.claude/guardrails.json` in the project
// cwd (see schemas/guardrails.schema.json). Absence of that file disables every fleet-ops hook in
// that project: a project opts IN by adding the file, never by editing a hook. Unparseable or
// structurally invalid config disables them too — a broken config must never block a session.
// Node stdlib only, zero npm dependencies.

import process from "node:process";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

// --- tiny type predicates (light structural validation; no schema library) -------------------
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isStr = (v) => typeof v === "string";
const isNonEmptyStr = (v) => isStr(v) && v.length > 0;
const isStrArr = (v) => Array.isArray(v) && v.every(isStr);
const optional = (v, ok) => v === undefined || ok(v);

// Array of objects, each carrying the listed required non-empty string keys.
const isEntryArr = (v, required) =>
  Array.isArray(v) && v.every((e) => isObj(e) && required.every((k) => isNonEmptyStr(e[k])));

/**
 * Structural validation of a parsed guardrails object. Deliberately light: required keys +
 * types only. Anything that fails => the caller disables the hook (fail-open).
 */
export function isValidGuardrails(c) {
  if (!isObj(c)) return false;
  if (!isStr(c.contractVersion) || !/^\d+\.\d+\.\d+$/.test(c.contractVersion)) return false;
  if (!isNonEmptyStr(c.project)) return false;

  if (!optional(c.sourceGlobs, isStrArr)) return false;
  if (!optional(c.denyBash, (v) => isEntryArr(v, ["pattern", "reason"]))) return false;
  if (!optional(c.denyEdit, (v) => isEntryArr(v, ["pattern", "reason"]))) return false;

  if (
    !optional(
      c.seamGuards,
      (v) =>
        isEntryArr(v, ["name", "contentPattern", "reason"]) &&
        v.every((g) => isStrArr(g.allowedPaths)),
    )
  )
    return false;

  if (
    !optional(c.verify, (v) => {
      if (!isObj(v)) return false;
      if (!optional(v.typecheck, isStr)) return false;
      if (!optional(v.test, isStr)) return false;
      if (!optional(v.reviewerAgent, isStr)) return false;
      if (!optional(v.reviewerTrigger, (t) => t === "commit" || t === "stop")) return false;
      return optional(
        v.e2e,
        (e) => isObj(e) && isNonEmptyStr(e.command) && typeof e.auto === "boolean",
      );
    })
  )
    return false;

  if (
    !optional(c.lint, (v) => {
      if (!isObj(v)) return false;
      if (!optional(v.default, isStr)) return false;
      if (!optional(v.extensions, isStrArr)) return false;
      return optional(v.overrides, (o) => isEntryArr(o, ["match", "command"]));
    })
  )
    return false;

  if (!optional(c.stopHooks, (v) => isObj(v) && optional(v.shadowState, (b) => typeof b === "boolean")))
    return false;

  return true;
}

/** Load + validate `.claude/guardrails.json`. Returns the config object, or null if disabled. */
export function loadGuardrails(cwd = process.cwd()) {
  let raw;
  try {
    raw = fs.readFileSync(path.join(cwd, ".claude", "guardrails.json"), "utf8");
  } catch {
    return null; // absent -> hooks disabled for this project
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null; // unparseable -> disabled, never blocked
  }
  return isValidGuardrails(parsed) ? parsed : null;
}

/**
 * LINE-1 GATE for every hook: kill-switch first, then config. Exits 0 silently when the hook
 * should not run at all. `FLEET_OPS_HOOKS=0` disables the whole fleet for the session.
 */
export function gateOrExit(cwd = process.cwd()) {
  if (process.env.FLEET_OPS_HOOKS === "0") process.exit(0);
  const cfg = loadGuardrails(cwd);
  if (!cfg) process.exit(0);
  return cfg;
}

/**
 * Read the JSON hook payload from stdin and hand it to `handler`. Malformed payload, stdin
 * errors, or any throw inside the handler => exit 0 (fail-open). Only an explicit
 * `process.exit(2)` inside the handler blocks.
 */
export function readPayload(handler) {
  let raw = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("error", () => process.exit(0));
  process.stdin.on("data", (c) => (raw += c));
  process.stdin.on("end", () => {
    let payload;
    try {
      payload = JSON.parse(raw || "{}");
    } catch {
      process.exit(0); // can't parse -> don't block
    }
    if (!isObj(payload)) process.exit(0);
    try {
      handler(payload);
    } catch {
      process.exit(0); // a crashing guard must never block the session
    }
    process.exit(0);
  });
}

// --- paths (Windows-safe: always forward slashes before any regex match) ---------------------

export const normPath = (p) => String(p ?? "").replace(/\\/g, "/");

/** Path as the config authors it: repo-relative, forward slashes. Absolute paths are trimmed. */
export function toRepoRelative(fp, cwd = process.cwd()) {
  const f = normPath(fp);
  const root = normPath(cwd).replace(/\/+$/, "");
  if (!root) return f.replace(/^\/+/, "");
  const ci = process.platform === "win32";
  const a = ci ? f.toLowerCase() : f;
  const b = ci ? root.toLowerCase() : root;
  if (a === b) return "";
  if (a.startsWith(b + "/")) return f.slice(root.length + 1);
  return f.replace(/^\/+/, ""); // already relative, or outside the repo
}

/** True when `rel` is `prefix` itself or lives under it. Prefixes are directories or exact files. */
export function underPrefix(rel, prefix) {
  const p = normPath(prefix).replace(/^\.\//, "").replace(/\/+$/, "");
  if (!p) return true;
  const ci = process.platform === "win32";
  const a = ci ? rel.toLowerCase() : rel;
  const b = ci ? p.toLowerCase() : p;
  return a === b || a.startsWith(b + "/");
}

// --- regex / glob ----------------------------------------------------------------------------

/** Compile a config-supplied regex. Returns null (=> entry skipped) rather than throwing. */
export function safeRegExp(src, flags = "") {
  try {
    return new RegExp(src, flags);
  } catch {
    return null;
  }
}

/**
 * Minimal glob -> RegExp (no dependencies). Supports `**`, `*`, `?`; everything else is literal.
 * e.g. `src/**\/*.ts` matches `src/a.ts` and `src/b/c.ts` but not `docs/a.ts`.
 */
export function globToRegExp(glob) {
  const g = normPath(glob).replace(/^\.\//, "");
  let re = "";
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === "*") {
      if (g[i + 1] === "*") {
        i++;
        if (g[i + 1] === "/") {
          i++;
          re += "(?:[^/]*/)*"; // `**/` = any number of leading segments (including none)
        } else {
          re += ".*";
        }
      } else {
        re += "[^/]*";
      }
    } else if (c === "?") {
      re += "[^/]";
    } else if (".+^${}()|[]\\".includes(c)) {
      re += "\\" + c;
    } else {
      re += c;
    }
  }
  return safeRegExp("^" + re + "$", process.platform === "win32" ? "i" : "");
}

// --- command execution (config strings => always through a shell, never assumed POSIX) --------

const MAX_BUFFER = 16 * 1024 * 1024;

// "I couldn't even find that program." cmd.exe reports it as plain exit 1, so the exit code alone
// isn't enough on Windows — match the shells' canonical wording too, bounded to a short output so
// a real tool that merely prints those words in a failure report is not misread as a missing tool.
const NOT_FOUND_RE = /is not recognized as an internal or external command|command not found|: not found/i;

/** Run a command. Never throws: returns { ok, status, out, spawnFailed }. */
export function run(cmd, opts = {}) {
  const r = spawnSync(cmd, {
    shell: true,
    encoding: "utf8",
    stdio: "pipe",
    maxBuffer: MAX_BUFFER,
    ...opts,
  });
  const out = (r.stdout || "") + (r.stderr || "");
  // "No result" outcomes, all of which fail OPEN rather than block a turn:
  //   r.error                 the shell itself could not be spawned
  //   r.status null/undefined killed by a signal
  //   126 / 127 / 9009        sh "not executable" / "command not found", cmd.exe "not recognized"
  //   exit 1 + not-found text  cmd.exe's wording for a missing program (see NOT_FOUND_RE)
  // A misconfigured or unavailable tool is not evidence that the user's code is broken, and a
  // command that can never run would otherwise block every single turn in that project.
  const notFound =
    r.status === 126 ||
    r.status === 127 ||
    r.status === 9009 ||
    (r.status === 1 && out.length < 400 && NOT_FOUND_RE.test(out));
  const spawnFailed =
    Boolean(r.error) || r.status === null || r.status === undefined || notFound;
  return { ok: !spawnFailed && r.status === 0, status: r.status, out, spawnFailed };
}

/** Run a command for its stdout; any failure yields "". */
export function shQuiet(cmd) {
  const r = run(cmd);
  return r.spawnFailed || r.status !== 0 ? "" : String(r.out ?? "");
}

/** Trim very long command output before feeding it back to the model. */
export function tail(text, limit = 12000) {
  const s = String(text ?? "");
  return s.length <= limit ? s : "…(truncated)…\n" + s.slice(-limit);
}

// --- working tree ------------------------------------------------------------------------------

/**
 * Union of staged + unstaged + untracked paths (forward slashes, de-duped). `untracked` is
 * returned as a normalised newline-joined string because it participates verbatim in the
 * change-state hash.
 *
 * Our own marker files under `.claude/.state/` are filtered out on purpose: in a project that
 * doesn't gitignore them they would appear as untracked, changing the hash the moment a gate
 * stamps it — and the gate would then fire on every single Stop instead of once per change-state.
 */
export function workingTreeChanges() {
  const tracked = shQuiet("git diff --name-only") + shQuiet("git diff --cached --name-only");
  const clean = (s) =>
    s
      .split(/\r?\n/)
      .map((f) => normPath(f.trim()))
      .filter(Boolean)
      .filter((f) => !f.startsWith(STATE_DIR + "/"));
  const untrackedList = clean(shQuiet("git ls-files --others --exclude-standard"));
  const files = [...new Set([...clean(tracked), ...untrackedList])];
  return { files, untracked: untrackedList.join("\n") };
}

/** sha256 over the full working-tree diff + the untracked list (+ optional extra salt). */
export function changeStateHash(untracked, extra = "") {
  return createHash("sha256")
    .update(shQuiet("git diff HEAD") + "\n--untracked--\n" + untracked + extra)
    .digest("hex");
}

// --- once-per-change-state marker --------------------------------------------------------------

export const STATE_DIR = ".claude/.state";

const LOCKFILES = ["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock"];

/**
 * Extra input for the verify cache key: the lockfile and the verify config. A dependency bump or a
 * changed command can turn a green run red without touching a source file, so either one must
 * invalidate a cached pass.
 */
export function verifyCacheExtra(verify, untracked = "") {
  let lock = "";
  for (const name of LOCKFILES) {
    try {
      lock = fs.readFileSync(name, "utf8");
      break;
    } catch {
      /* try the next lockfile */
    }
  }
  const lockHash = createHash("sha256").update(lock).digest("hex");
  // HEAD too: a pull or merge under an unchanged dirty diff changes the code the diff sits on.
  const head = shQuiet("git rev-parse HEAD").trim();
  return `\n--head--\n${head}\n--verify--\n${JSON.stringify(verify ?? {})}\n--lock--\n${lockHash}\n--untracked-content--\n${untrackedContentHash(untracked)}`;
}

/**
 * `git diff` never shows untracked files and the change-state hashes only see their NAMES, so an
 * edit to a new file would otherwise keep serving a stale cached pass or review. Hash contents too.
 */
function untrackedContentHash(untracked) {
  const h = createHash("sha256");
  for (const f of String(untracked).split("\n").filter(Boolean)) {
    try {
      h.update(f + "\0").update(fs.readFileSync(f));
    } catch {
      h.update(f + "\0unreadable");
    }
  }
  return h.digest("hex");
}

/**
 * Hash of the whole branch's change against the default branch (committed + uncommitted +
 * untracked), for the commit-time reviewer gate. Unlike changeStateHash it does not move when the
 * same work is split across several commits, so one review covers a series of logical commits.
 * Known limits: with no origin/* ref the base falls back to HEAD, so each commit re-asks once; and
 * `git add` of a new file between the ask and the retry moves it from the untracked section into
 * the diff text, which also re-asks once. Both cost one extra prompt, never a lockout.
 */
export function branchStateHash(untracked) {
  const base =
    ["origin/HEAD", "origin/main", "origin/master"]
      .map((ref) => shQuiet(`git merge-base HEAD ${ref}`).trim())
      .find(Boolean) || "HEAD";
  return createHash("sha256")
    .update(shQuiet(`git diff ${base}`) + "\n--untracked--\n" + untracked + untrackedContentHash(untracked))
    .digest("hex");
}

/** Save a command's full output under STATE_DIR; returns the path, or "" when unwritable. */
export function saveLog(name, text) {
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    const p = path.join(STATE_DIR, name);
    fs.writeFileSync(p, String(text ?? ""));
    return normPath(p);
  } catch {
    return "";
  }
}

export function readMarker(name) {
  try {
    return fs.readFileSync(path.join(STATE_DIR, name), "utf8").trim();
  } catch {
    return "";
  }
}

/**
 * Best-effort stamp. Callers write the marker BEFORE blocking so the gate fires exactly once.
 * Returns false when the marker could not be written: a gate with no loop guard of its own (the
 * PreToolUse commit gate) must then let the action through rather than deny it forever.
 */
export function writeMarker(name, value) {
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(path.join(STATE_DIR, name), value);
    return true;
  } catch {
    return false;
  }
}
