#!/usr/bin/env node
// fleet-ops Stop hook (opt-in via `stopHooks.shadowState`): catch the React "shadow state"
// regression class before it lands. Off unless the project's `.claude/guardrails.json` enables it;
// no guardrails.json => this hook does nothing at all (exit 0).
//
// A client component that seeds local state from a prop — `const [x, setX] = useState(initialX)` —
// and renders from that state will NOT update when the server re-renders (revalidatePath /
// router.refresh()): the refresh merges the fresh payload but React deliberately preserves the
// existing useState, so the new prop is ignored until a full remount (hard reload). The cure is a
// reconcile `useEffect` keyed on the prop, or reading straight from props.
//
// Scans only the client .tsx files changed in the working tree, flags `useState(initialX)` with no
// `useEffect` reconciling `initialX`, and blocks ONCE per change-state (loop-safe marker) so a
// confirmed false positive doesn't nag. Pure file scan, no npm. Exit 2 => stderr -> agent.

import process from "node:process";
import { readFileSync } from "node:fs";
import {
  gateOrExit,
  readPayload,
  workingTreeChanges,
  changeStateHash,
  readMarker,
  writeMarker,
} from "./lib/config.mjs";

const cfg = gateOrExit();
if (cfg.stopHooks?.shadowState !== true) process.exit(0);

const MARKER = "shadow-state-checked";

// Crude comment stripper — enough to avoid matching useState/useEffect inside comments.
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
}

// Return the prop-seed identifiers that are shadowed without a reconcile effect.
function findCandidates(src) {
  const code = stripComments(src);
  if (!/['"]use client['"]/.test(code)) return [];

  const out = [];
  const seen = new Set();
  // const [x, setX] = useState(ARG) — ARG a bare identifier (skip literals, () => …, {…}, [], calls).
  const useStateRe = /useState\s*(?:<[^>]*>)?\s*\(\s*([A-Za-z_$][\w$]*)\s*\)/g;
  let m;
  while ((m = useStateRe.exec(code))) {
    const arg = m[1];
    if (seen.has(arg)) continue;

    // Prop-seed signal: the `initial*` naming convention, OR a destructure-rename from a prop
    // (`propName: arg`).
    const looksLikePropSeed =
      /^initial[A-Z0-9]/.test(arg) ||
      new RegExp(`[,{]\\s*[A-Za-z_$][\\w$]*\\s*:\\s*${arg}\\b`).test(code);
    if (!looksLikePropSeed) continue;

    // Reconciled if any useEffect dependency array mentions arg (the fix pattern).
    const reconciled = new RegExp(`useEffect\\s*\\([\\s\\S]*?\\[[^\\]]*\\b${arg}\\b[^\\]]*\\]`).test(code);
    if (reconciled) continue;

    seen.add(arg);
    out.push(arg);
  }
  return out;
}

readPayload((payload) => {
  if (payload.stop_hook_active) return; // don't re-fire on our own continuation

  const { files, untracked } = workingTreeChanges();
  const candidates = files.filter(
    (f) => /\.tsx$/i.test(f) && !/\.(test|spec|stories)\.tsx$/i.test(f) && !f.startsWith("e2e/"),
  );
  if (candidates.length === 0) return;

  const hits = [];
  for (const f of candidates) {
    let src = "";
    try {
      src = readFileSync(f, "utf8");
    } catch {
      continue; // deleted / unreadable
    }
    for (const arg of findCandidates(src))
      hits.push(`  • ${f} — useState(${arg}) has no reconciling useEffect`);
  }
  if (hits.length === 0) return;

  // Block once per distinct change-state (the hits participate in the hash so a new candidate
  // re-fires). Stamp BEFORE blocking so the gate fires exactly once.
  const hash = changeStateHash(untracked, "\n--hits--\n" + hits.join("\n"));
  if (readMarker(MARKER) === hash) return;
  writeMarker(MARKER, hash);

  process.stderr.write(
    "[fleet-ops:shadow-state-guard] Possible shadow state (a prop seeded into useState, never\n" +
      "reconciled) — these won't update on revalidatePath/router.refresh() and will need a hard reload:\n\n" +
      hits.join("\n") +
      "\n\nFor each: if the state renders server-owned data, add a reconcile `useEffect` keyed on the\n" +
      "prop, or read straight from props. If it's intentionally seed-once client view-state (a toggle,\n" +
      "a draft), say so and finish — this won't re-fire for the same change-state.",
  );
  process.exit(2);
});
