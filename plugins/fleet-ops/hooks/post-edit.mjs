#!/usr/bin/env node
// fleet-ops PostToolUse hook (Edit|Write|MultiEdit): lint the one file that just changed.
// The command comes from `lint` in `.claude/guardrails.json` — the first matching
// `lint.overrides[]` entry, else `lint.default`; `{file}` is substituted with the quoted path.
// No guardrails.json (or no lint config) => this hook does nothing at all (exit 0).
// Exit 2 with the linter's output => stderr -> agent. Spawn failures fail open.

import process from "node:process";
import { gateOrExit, readPayload, toRepoRelative, safeRegExp, run, tail } from "./lib/config.mjs";

const cfg = gateOrExit();

const DEFAULT_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs"];

readPayload((payload) => {
  const lint = cfg.lint;
  if (!lint) return; // linting not configured for this project

  const input = payload.tool_input ?? {};
  const rel = toRepoRelative(String(input.file_path ?? ""));
  if (!rel) return;
  if (rel.includes('"')) return; // unquotable path -> fail open rather than mangle the command

  const extensions = Array.isArray(lint.extensions) ? lint.extensions : DEFAULT_EXTENSIONS;
  const lower = rel.toLowerCase();
  if (!extensions.some((e) => lower.endsWith(String(e).toLowerCase()))) return;

  // First matching override wins; `exclude` opts a path back out of that override.
  let template = lint.default;
  for (const o of lint.overrides ?? []) {
    const match = safeRegExp(o.match, "i");
    if (!match || !match.test(rel)) continue;
    const exclude = o.exclude ? safeRegExp(o.exclude, "i") : null;
    if (exclude && exclude.test(rel)) continue;
    template = o.command;
    break;
  }
  if (!template) return; // no override matched and no default -> nothing to run

  // Accept both authoring styles: `... {file}` and `... "{file}"` — normalise the
  // pre-quoted form first so the substitution never emits a double-quoted path.
  const cmd = String(template).split(`"{file}"`).join("{file}").split("{file}").join(`"${rel}"`);
  const r = run(cmd);
  if (r.spawnFailed || r.ok) return; // couldn't run it, or it passed

  process.stderr.write(
    `[fleet-ops:post-edit] lint failed on ${rel} — fix before continuing:\n\n${tail(r.out)}`,
  );
  process.exit(2);
});
