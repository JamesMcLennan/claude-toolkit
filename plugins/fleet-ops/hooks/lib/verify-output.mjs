// fleet-ops — pure helpers for the verify gate: turn a failed command's output into a short,
// actionable message, and recognise a `git commit` for the commit-time reviewer gate.
// Node stdlib only. Everything here is pure so lib/verify-output.test.mjs can pin it.

const MAX_LINES = 15;
const FALLBACK_CHARS = 3000;

// Output that means the toolchain could not load, not that the code is wrong: a missing or
// half-installed dependency fails hundreds of type errors and every suite that imports it, and
// the model then debugs code that is fine.
//
// Only a line that IS the error counts — a runtime `Error:` line or tsc's own TS2307 — never the
// same words quoted inside an assertion diff, so a test that asserts the message can't trip it.
const ENV_LINE =
  /^\s*(?:(?:Caused by: )?Error(?: \[ERR_MODULE_NOT_FOUND\])?: (?:Cannot find (?:package|module)|Failed to resolve import)|\S.*\(\d+,\d+\): error TS2307: Cannot find module) ['"]([^'"]+)['"]/m;

// Specifiers that live in the project, not node_modules: relative, absolute (POSIX or Windows) and
// path aliases. One that doesn't resolve is a code bug — a typo, a moved file — not the env.
const LOCAL_SPECIFIER = /^(?:\.|\/|[A-Za-z]:[\\/]|@\/|~\/|#)/;

/** The missing package named in the output, or null when the failure looks like real code. */
export function envBreakage(out) {
  const m = String(out ?? "").match(ENV_LINE);
  if (!m || LOCAL_SPECIFIER.test(m[1])) return null;
  return m[1];
}

const uniq = (xs) => [...new Set(xs)];

/**
 * A short failure message: one line for a broken environment, else the error count plus the first
 * MAX_LINES error lines (tsc `error TS…`, vitest `FAIL …` + its totals), else a short tail.
 * `logPath` is where the caller saved the full output.
 */
export function summariseFailure(label, out, logPath) {
  const s = String(out ?? "");
  const missing = envBreakage(s);
  const summary = summariseErrors(label, s, logPath);
  if (!missing) return summary;
  // Lead with the likely cause but keep the (capped) errors below it, so a real code error that
  // happens to sit beside a missing package is still visible.
  return (
    `[fleet-ops:final-verify] Likely environment, not the diff: package ${missing} not found. ` +
    `Reinstall dependencies (e.g. npm ci, then regenerate any generated clients) before debugging ` +
    `code; if it is installed, check the import.\n\n${summary}`
  );
}

function summariseErrors(label, s, logPath) {
  const where = logPath ? ` Full output: ${logPath}` : "";
  const lines = s.split(/\r?\n/);
  const tsErrors = lines.filter((l) => /\berror TS\d+:/.test(l));
  if (tsErrors.length) {
    const shown = tsErrors.slice(0, MAX_LINES).join("\n");
    const more = tsErrors.length > MAX_LINES ? `\n…and ${tsErrors.length - MAX_LINES} more.` : "";
    return `[fleet-ops:final-verify] ${label} failed: ${tsErrors.length} type error(s).${where}\n\n${shown}${more}`;
  }

  const failed = uniq(lines.filter((l) => /^\s*(?:FAIL|×|✗)\s/.test(l)).map((l) => l.trim()));
  if (failed.length) {
    const totals = lines.filter((l) => /^\s*(?:Test Files|Tests)\s/.test(l)).map((l) => l.trim());
    const shown = failed.slice(0, MAX_LINES).join("\n");
    const more = failed.length > MAX_LINES ? `\n…and ${failed.length - MAX_LINES} more.` : "";
    return `[fleet-ops:final-verify] ${label} failed.${where}\n\n${shown}${more}\n\n${totals.join("\n")}`.trimEnd();
  }

  const t = s.length <= FALLBACK_CHARS ? s : "…(truncated)…\n" + s.slice(-FALLBACK_CHARS);
  return `[fleet-ops:final-verify] ${label} failed.${where}\n\n${t}`;
}

// `git` must head a command segment (start, or after ; & | ( ` or a newline, optionally behind
// VAR=value assignments), so `echo git commit` or `grep "git commit" notes` never count. Flags
// between `git` and `commit` may carry quoted values: `git -C "F:/x y" commit`.
const GIT_COMMIT =
  /(?:^|[;&|(`\n])\s*(?:\w+=\S*\s+)*git(?:\s+-{1,2}[\w-]+(?:[= ](?!commit\b)(?:[^\s"']|"[^"]*"|'[^']*')+)?)*\s+commit(?![\w-])/;

/**
 * True when a (prose-stripped) Bash command runs `git commit`. `git commit-tree` and text that
 * merely mentions a commit do not count.
 */
export function isGitCommit(cmd) {
  return GIT_COMMIT.test(String(cmd ?? ""));
}
