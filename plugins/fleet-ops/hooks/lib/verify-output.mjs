// fleet-ops — pure helpers for the verify gate: turn a failed command's output into a short,
// actionable message, and recognise a `git commit` for the commit-time reviewer gate.
// Node stdlib only. Everything here is pure so lib/verify-output.test.mjs can pin it.

const MAX_LINES = 15;
const FALLBACK_CHARS = 3000;

// Output that means the toolchain could not load, not that the code is wrong: a missing or
// half-installed dependency fails hundreds of type errors and every suite that imports it, and
// the model then debugs code that is fine.
const ENV_PATTERNS = [
  /ERR_MODULE_NOT_FOUND/,
  /Cannot find (?:package|module) ['"]([^'"]+)['"]/,
  /Failed to resolve import ['"]([^'"]+)['"]/,
];

/** The first missing module named in the output, or null when the failure looks like real code. */
export function envBreakage(out) {
  const s = String(out ?? "");
  let hit = false;
  for (const re of ENV_PATTERNS) {
    const m = s.match(re);
    if (!m) continue;
    hit = true;
    // A relative import that doesn't resolve is a code bug (a typo, a moved file), not the env.
    if (m[1] && (m[1].startsWith(".") || m[1].startsWith("/"))) return null;
    if (m[1]) return m[1];
  }
  return hit ? "(unnamed module)" : null;
}

const uniq = (xs) => [...new Set(xs)];

/**
 * A short failure message: one line for a broken environment, else the error count plus the first
 * MAX_LINES error lines (tsc `error TS…`, vitest `FAIL …` + its totals), else a short tail.
 * `logPath` is where the caller saved the full output.
 */
export function summariseFailure(label, out, logPath) {
  const s = String(out ?? "");
  const where = logPath ? ` Full output: ${logPath}` : "";

  const missing = envBreakage(s);
  if (missing) {
    return (
      `[fleet-ops:final-verify] ${label} could not run: dependencies look broken (module ` +
      `${missing} not found). This is the environment, not the diff — reinstall dependencies ` +
      `(e.g. npm ci, then regenerate any generated clients) before debugging code.${where}`
    );
  }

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

/**
 * True when a (prose-stripped) Bash command runs `git commit`. `git commit-tree` and text that
 * merely mentions a commit do not count; flags between `git` and `commit` (`git -c x=y commit`) do.
 */
export function isGitCommit(cmd) {
  return /(?:^|[;&|(\n]\s*|\s)git(?:\s+-{1,2}[\w-]+(?:[= ](?!commit\b)\S+)?)*\s+commit(?![\w-])/.test(
    String(cmd ?? ""),
  );
}
