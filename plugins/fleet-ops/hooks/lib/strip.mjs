// fleet-ops — "prose-carrier" argument stripping for denyBash matching.
//
// WHY: `denyBash[].pattern` used to be tested against the ENTIRE Bash command string, so merely
// NAMING a denied phrase blocked the turn — `git commit -m "removed prisma migrate reset deny"` and
// `gh pr create --body "...prisma migrate reset..."` were both blocked in live use (worked around
// with `-F <file>` / `--body-file`). A commit message is prose, never an execution.
//
// WHAT: build a second, "stripped" view of the command in which the CONTENTS of quoted arguments
// (and heredoc bodies) are blanked out — but ONLY inside segments whose head program is a known
// prose carrier (`git`, `gh`), whose quoted args are messages/bodies and are never executed.
// Every other head (bash, sh, node, npm, npx, pwsh, cmd, …) is left completely untouched, because
// there a quoted arg can be an executable payload: `bash -c "prisma migrate reset"` must still be
// caught. Splitting is per SEGMENT (`&&`, `||`, `;`, `|`, `&`, newline) so
// `git commit -m "x" && prisma migrate reset` still matches on segment 2.
//
// HOW: rather than literally re-joining processed segments (which could invent adjacencies that
// were not in the original — `\s` in a pattern happily spans an injected separator), the stripped
// view is the ORIGINAL string with the blanked ranges overwritten by spaces. Same length, same
// separators, same offsets; only the prose disappears. Blanking preserves the surrounding quote
// characters, so `git push --force` — head `git`, but the phrase is OUTSIDE any quote — is
// untouched and still matches.
//
// FAIL-OPEN: any throw anywhere in here returns the ORIGINAL command, i.e. exactly the old
// behaviour. This module must never be the reason a guard stops guarding *or* stops the session.
// Node stdlib only.

/** Head programs whose quoted arguments are prose (messages, bodies, titles) — never executed. */
const PROSE_CARRIERS = new Set(["git", "gh"]);

/** `/usr/bin/git`, `git.exe`, `"git"` -> `git`. */
function normaliseHead(tok) {
  let t = tok.replace(/^["']|["']$/g, "");
  const cut = Math.max(t.lastIndexOf("/"), t.lastIndexOf("\\"));
  if (cut >= 0) t = t.slice(cut + 1);
  return t.toLowerCase().replace(/\.(exe|cmd|bat)$/, "");
}

/**
 * One quote/heredoc-aware left-to-right pass. Records, in ORIGINAL string offsets:
 *   quoted   — content ranges of single/double-quoted spans (quote chars themselves excluded)
 *   heredocs — body ranges of `<<EOF` / `<<'EOF'` / `<<-EOF` blocks, tagged with `owner`: the
 *              offset of the `<<` token, so the body is attributed to the segment that OPENED it
 *              (the body physically lives after the newline, i.e. in the next segment's range)
 *   seps     — unquoted segment separators as `{ at, len }` (`;` `&` `&&` `|` `||` newline)
 * An unterminated quote aborts the scan: everything after it stays unrecorded and therefore
 * un-blanked, which errs toward matching (blocking), never toward silently letting a command past.
 */
function scan(s) {
  const quoted = [];
  const heredocs = [];
  const seps = [];
  let pending = []; // heredocs opened on the current line, awaiting their body
  let i = 0;

  while (i < s.length) {
    const c = s[i];

    if (c === "\\") {
      i += 2; // escaped char outside quotes
      continue;
    }

    if (c === "'") {
      const end = s.indexOf("'", i + 1);
      if (end < 0) break; // unterminated
      quoted.push({ start: i + 1, end });
      i = end + 1;
      continue;
    }

    if (c === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== '"') j += s[j] === "\\" ? 2 : 1;
      if (j >= s.length) break; // unterminated
      quoted.push({ start: i + 1, end: j });
      i = j + 1;
      continue;
    }

    // heredoc opener (but not a `<<<` herestring)
    if (c === "<" && s[i + 1] === "<" && s[i + 2] !== "<") {
      const m = /^<<(-?)\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\2/.exec(s.slice(i));
      if (m) {
        pending.push({ delim: m[3], indented: m[1] === "-", owner: i });
        i += m[0].length;
        continue;
      }
    }

    if (c === "\n" && pending.length) {
      let pos = i + 1;
      for (const h of pending) {
        const bodyStart = pos;
        let bodyEnd = s.length;
        let after = s.length;
        let lineStart = pos;
        while (lineStart <= s.length) {
          let lineEnd = s.indexOf("\n", lineStart);
          if (lineEnd < 0) lineEnd = s.length;
          const line = s.slice(lineStart, lineEnd);
          if ((h.indented ? line.replace(/^[\t ]+/, "") : line).trimEnd() === h.delim) {
            bodyEnd = lineStart;
            after = Math.min(lineEnd + 1, s.length);
            break;
          }
          if (lineEnd >= s.length) break;
          lineStart = lineEnd + 1;
        }
        heredocs.push({ start: bodyStart, end: bodyEnd, owner: h.owner });
        pos = after;
      }
      pending = [];
      seps.push({ at: i, len: 1 }); // the newline still ends the segment
      i = pos;
      continue;
    }

    if (c === ";" || c === "\n") {
      seps.push({ at: i, len: 1 });
      i++;
      continue;
    }
    if (c === "&" || c === "|") {
      const len = s[i + 1] === c ? 2 : 1; // `&&` / `||` are one separator, not two
      seps.push({ at: i, len });
      i += len;
      continue;
    }

    i++;
  }

  return { quoted, heredocs, seps };
}

/** Segment ranges [start, end) derived from the separator offsets. */
function segmentsOf(s, seps) {
  const out = [];
  let start = 0;
  for (const { at, len } of seps) {
    out.push({ start, end: at });
    start = at + len;
  }
  out.push({ start, end: s.length });
  return out.filter((r) => r.end > r.start);
}

/** First real word of a segment: skips whitespace, `(`/`{`, and `VAR=value` prefixes. */
function headOf(s, seg) {
  let i = seg.start;
  for (;;) {
    while (i < seg.end && /[\s(){]/.test(s[i])) i++;
    let j = i;
    while (j < seg.end && !/\s/.test(s[j])) j++;
    const tok = s.slice(i, j);
    if (!tok) return "";
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tok)) {
      i = j; // env-var prefix (`FOO=1 git commit …`) — keep looking
      continue;
    }
    return normaliseHead(tok);
  }
}

/**
 * The view that denyBash patterns should be tested against: the original command with prose-carrier
 * quoted args / heredoc bodies blanked to spaces. Returns the ORIGINAL string on any failure.
 */
export function stripProseArgs(command) {
  const s = String(command ?? "");
  try {
    const { quoted, heredocs, seps } = scan(s);
    if (!quoted.length && !heredocs.length) return s;

    const segs = segmentsOf(s, seps);
    const isProse = (at) => {
      const seg = segs.find((r) => at >= r.start && at < r.end);
      return seg ? PROSE_CARRIERS.has(headOf(s, seg)) : false;
    };

    const blanks = [
      ...quoted.filter((q) => isProse(q.start - 1)), // -1: the opening quote's own offset
      ...heredocs.filter((h) => isProse(h.owner)),
    ];
    if (!blanks.length) return s;

    const chars = [...s];
    for (const b of blanks) {
      for (let i = Math.max(0, b.start); i < Math.min(chars.length, b.end); i++) chars[i] = " ";
    }
    return chars.join("");
  } catch {
    return s; // fail-open: behave exactly as before the stripping existed
  }
}

export const __testing = { PROSE_CARRIERS, headOf, scan, segmentsOf };
