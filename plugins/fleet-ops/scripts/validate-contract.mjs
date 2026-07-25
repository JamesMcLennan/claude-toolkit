#!/usr/bin/env node
// fleet-ops project contract validator.
//
//   node validate-contract.mjs <projectPath> [--json] [--tier full|light]
//
// Checks a project against standards/contract.v1.json. Node stdlib only — no npm deps, no schema
// library — so it runs in any repo regardless of what is installed there.
//
// Exit codes: 0 = clean, 1 = warnings only, 2 = one or more violations.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STANDARDS = path.join(HERE, '..', 'standards');
const SCHEMA_PATH = path.join(HERE, '..', 'schemas', 'guardrails.schema.json');

// ---------------------------------------------------------------------------
// small helpers
// ---------------------------------------------------------------------------

/** Windows-safe: everything is matched against forward-slash form. */
const norm = (p) => String(p).replace(/\\/g, '/');

const readText = (p) => {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch {
    return null;
  }
};

const readJson = (p) => {
  const raw = readText(p);
  if (raw === null) return { ok: false, missing: true };
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch (err) {
    return { ok: false, missing: false, error: err.message };
  }
};

const exists = (p) => {
  try {
    fs.statSync(p);
    return true;
  } catch {
    return false;
  }
};

const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

const listDirs = (p) => {
  try {
    return fs
      .readdirSync(p, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
};

const listFiles = (p) => {
  try {
    return fs
      .readdirSync(p, { withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
};

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const out = { project: null, json: false, tier: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') out.json = true;
    else if (a === '--tier') out.tier = argv[++i];
    else if (a.startsWith('--tier=')) out.tier = a.slice('--tier='.length);
    else if (a === '-h' || a === '--help') out.help = true;
    else if (!a.startsWith('-') && out.project === null) out.project = a;
  }
  return out;
}

const USAGE = `Usage: node validate-contract.mjs <projectPath> [--json] [--tier full|light]

  <projectPath>  repository root to validate
  --json         machine-readable output
  --tier         override the tier (default: from ~/.claude/fleet.json, else "full")

Exit: 0 clean, 1 warnings only, 2 violations.`;

// ---------------------------------------------------------------------------
// fleet.json
// ---------------------------------------------------------------------------

/** Returns { entries: [...] } from ~/.claude/fleet.json, tolerating a few plausible shapes. */
function loadFleet() {
  const p = process.env.FLEET_JSON || path.join(os.homedir(), '.claude', 'fleet.json');
  const res = readJson(p);
  if (!res.ok) return { present: false, entries: [] };
  const v = res.value;
  let entries = [];
  if (Array.isArray(v)) entries = v;
  else if (Array.isArray(v?.projects)) entries = v.projects;
  else if (v && typeof v === 'object') {
    // map form: { "slug": { path, tier, ports } }
    entries = Object.entries(v)
      .filter(([, e]) => e && typeof e === 'object' && !Array.isArray(e))
      .map(([k, e]) => ({ name: k, ...e }));
  }
  return { present: true, entries: entries.filter((e) => e && typeof e === 'object') };
}

function fleetEntryFor(fleet, projectRoot) {
  const want = norm(path.resolve(projectRoot)).toLowerCase().replace(/\/+$/, '');
  return (
    fleet.entries.find((e) => {
      const raw = e.path ?? e.root ?? e.dir;
      if (typeof raw !== 'string') return false;
      return norm(path.resolve(raw)).toLowerCase().replace(/\/+$/, '') === want;
    }) ?? null
  );
}

function portsOf(entry) {
  if (!entry) return { dev: null, e2e: null };
  const dev = entry.dev ?? entry.devPort ?? entry.ports?.dev ?? null;
  let e2e = entry.e2e ?? entry.e2ePort ?? entry.ports?.e2e ?? null;
  // fleet.mjs writes e2e as a [lo, hi] block range; the base port is what configs mention.
  if (Array.isArray(e2e)) e2e = e2e[0] ?? null;
  return { dev, e2e };
}

// ---------------------------------------------------------------------------
// hand-rolled JSON Schema subset validator (draft-07 features used by our schema)
// ---------------------------------------------------------------------------

function validateAgainstSchema(value, schema, where, errors) {
  const label = where || '(root)';

  if (schema.type) {
    const t = schema.type;
    const actual = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
    const ok =
      (t === 'object' && actual === 'object') ||
      (t === 'array' && actual === 'array') ||
      (t === 'string' && actual === 'string') ||
      (t === 'number' && actual === 'number') ||
      (t === 'integer' && Number.isInteger(value)) ||
      (t === 'boolean' && actual === 'boolean');
    if (!ok) {
      errors.push(`${label}: expected ${t}, got ${actual}`);
      return; // no point descending
    }
  }

  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    errors.push(`${label}: must be one of ${schema.enum.join(', ')}`);
  }

  if (typeof value === 'string') {
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) {
      errors.push(`${label}: "${value}" does not match ${schema.pattern}`);
    }
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
      errors.push(`${label}: shorter than minLength ${schema.minLength}`);
    }
  }

  if (Array.isArray(value) && schema.items) {
    value.forEach((item, i) => validateAgainstSchema(item, schema.items, `${label}[${i}]`, errors));
  }

  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const req of schema.required ?? []) {
      if (!(req in value)) errors.push(`${label}: missing required key "${req}"`);
    }
    const props = schema.properties ?? {};
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!(key in props)) errors.push(`${label}: unknown key "${key}"`);
      }
    }
    for (const [key, sub] of Object.entries(props)) {
      if (key in value) {
        validateAgainstSchema(value[key], sub, where ? `${where}.${key}` : key, errors);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// markdown helpers
// ---------------------------------------------------------------------------

/** Top-level H2 headings, in order: [{ line, index, text }] */
function h2Headings(md) {
  const out = [];
  md.split(/\r?\n/).forEach((line, index) => {
    const m = /^##(?!#)\s+(.*)$/.exec(line);
    if (m) out.push({ line, index, text: m[1].trim() });
  });
  return out;
}

/**
 * Top-level bullet blocks under a given H2 (bullet plus its indented continuation lines).
 * Skips fenced code blocks and nested bullets.
 */
function bulletsUnderSection(md, headingPrefix) {
  const lines = md.split(/\r?\n/);
  let start = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^##(?!#)\s+(.*)$/.exec(lines[i]);
    if (m && m[1].trim().startsWith(headingPrefix)) {
      start = i + 1;
      break;
    }
  }
  if (start === -1) return [];

  const blocks = [];
  let current = null;
  let fenced = false;
  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^##(?!#)\s+/.test(line) || /^#\s+/.test(line)) break;
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;

    if (/^[-*]\s+/.test(line)) {
      if (current) blocks.push(current);
      current = { line: i + 1, text: line.replace(/^[-*]\s+/, '') };
    } else if (current && /^\s+\S/.test(line)) {
      current.text += ` ${line.trim()}`;
    } else if (current && line.trim() === '') {
      blocks.push(current);
      current = null;
    }
  }
  if (current) blocks.push(current);
  return blocks;
}

// ---------------------------------------------------------------------------
// path-reference extraction (check 9)
// ---------------------------------------------------------------------------

/**
 * Backtick tokens that look like repo-relative paths.
 *
 * Deliberately conservative — a false "stale reference" is worse than a missed one. A token only
 * qualifies if it has an *internal* slash (so bare `ui/` from a structure tree is not a path claim)
 * and its first segment is a real top-level entry of the repo (so relative fragments such as
 * `db/prisma.ts`, written inside a tree diagram rooted elsewhere, are not treated as repo paths).
 *
 * KNOWN LIMITATION (deliberate, do not "fix" without new evidence): only backtick-quoted tokens
 * are considered, so paths written inside fenced code blocks and ASCII tree diagrams — the usual
 * home of a project's "spec-as-map" structure listing — are skipped. Matching those produced mass
 * false positives: tree diagrams are rooted at an arbitrary directory, elide levels, and mix
 * illustrative names with real ones, so almost every line reads as a broken repo path. The cost is
 * real: a structure tree that has drifted from disk is NOT detected by this check. That staleness
 * is owned by the fleet-audit fuzzy scanners, which weigh evidence instead of asserting existence.
 */
function extractPathRefs(md, root) {
  const topLevel = new Set(
    (() => {
      try {
        return fs.readdirSync(root).map((n) => n.toLowerCase());
      } catch {
        return [];
      }
    })(),
  );
  const refs = new Set();
  const re = /`([^`\n]+)`/g;
  let m;
  while ((m = re.exec(md)) !== null) {
    let tok = m[1].trim();
    if (!tok || /\s/.test(tok)) continue; // commands, prose
    tok = tok.replace(/[.,;:)\]]+$/, ''); // trailing punctuation
    if (/^[a-z]+:\/\//i.test(tok) || tok.startsWith('//')) continue; // URLs
    if (/[*<>{}$|?"[\]]/.test(tok)) continue; // globs + placeholders
    if (tok.startsWith('@')) continue; // package specifiers
    if (/^[A-Za-z]:/.test(tok) || tok.startsWith('/')) continue; // absolute / outside-repo
    if (tok.startsWith('..')) continue; // outside the repo
    if (/(^|\/)node_modules(\/|$)/.test(tok) || /(^|\/)\.git(\/|$)/.test(tok)) continue;
    tok = tok.replace(/^\.\//, '');
    const slash = tok.indexOf('/');
    if (slash <= 0 || slash === tok.length - 1) continue; // no slash, or only a trailing one
    const looksLikePath = tok.endsWith('/') || /\.[A-Za-z0-9]{1,6}$/.test(tok);
    if (!looksLikePath) continue;
    if (!topLevel.has(tok.slice(0, slash).toLowerCase())) continue; // not rooted in this repo
    refs.add(tok);
  }
  return [...refs];
}

// ---------------------------------------------------------------------------
// command resolution (check 5)
// ---------------------------------------------------------------------------

const PATH_LOOKUP_CACHE = new Map();

function onPath(bin) {
  if (PATH_LOOKUP_CACHE.has(bin)) return PATH_LOOKUP_CACHE.get(bin);
  const finder = process.platform === 'win32' ? 'where' : 'which';
  let ok = false;
  try {
    const r = spawnSync(finder, [bin], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
    ok = r.status === 0;
  } catch {
    ok = false;
  }
  PATH_LOOKUP_CACHE.set(bin, ok);
  return ok;
}

const ALWAYS_OK_BINS = new Set(['npx', 'node', 'npm', 'pnpm', 'yarn', 'bun', 'deno']);
const NPM_BUILTINS = new Set(['test', 'start', 'install', 'ci', 'run', 'exec', 'audit', 'build']);

/** Best-effort: returns null when resolvable, else a reason string. */
function resolveCommand(cmd, root, pkgScripts) {
  const cleaned = cmd.replace(/\{file\}/g, 'x');
  const segments = cleaned.split(/&&|\|\||;|\|/).map((s) => s.trim()).filter(Boolean);
  for (const seg of segments) {
    const tokens = seg.split(/\s+/).filter((t) => !/^[A-Z_][A-Z0-9_]*=/.test(t));
    if (!tokens.length) continue;
    const head = tokens[0].replace(/^["']|["']$/g, '');
    const headBase = norm(head).split('/').pop();

    // npm/pnpm/yarn script indirection
    if (['npm', 'pnpm', 'yarn'].includes(headBase)) {
      let i = 1;
      while (tokens[i] && tokens[i].startsWith('-')) i += 1;
      let script = tokens[i];
      if (script === 'run' || script === 'run-script') script = tokens[i + 1];
      if (!script || script.startsWith('-')) continue;
      if (NPM_BUILTINS.has(script) && !(script in pkgScripts)) continue;
      if (headBase === 'yarn' && !(script in pkgScripts)) {
        // `yarn <bin>` also runs local binaries; fall through to a soft pass
        continue;
      }
      if (!(script in pkgScripts)) return `npm script "${script}" is not defined in package.json`;
      continue;
    }

    if (ALWAYS_OK_BINS.has(headBase)) continue;
    if (head.includes('/') || head.includes('\\')) {
      if (exists(path.resolve(root, head))) continue;
      return `"${head}" does not exist on disk`;
    }
    if (exists(path.join(root, 'node_modules', '.bin', head))) continue;
    if (onPath(head)) continue;
    return `"${head}" was not found on PATH, in node_modules/.bin, or on disk`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// the checks
// ---------------------------------------------------------------------------

function run(root, tier, contract, contractVersion) {
  const findings = [];
  const byId = new Map(contract.checks.map((c) => [c.id, c]));
  const active = (id) => {
    const c = byId.get(id);
    return Boolean(c && c.tier.includes(tier));
  };
  const add = (id, message, opts = {}) => {
    const c = byId.get(id);
    findings.push({
      id,
      severity: opts.severity ?? c?.severity ?? 'warning',
      message,
      ...(opts.path ? { path: norm(opts.path) } : {}),
    });
  };

  const rel = (...p) => path.join(root, ...p);
  const claudeMdPath = rel('CLAUDE.md');
  const claudeMd = readText(claudeMdPath);

  // 1 — claude-md-exists -----------------------------------------------------
  if (active('claude-md-exists') && claudeMd === null) {
    add('claude-md-exists', 'CLAUDE.md is missing from the repository root.', { path: 'CLAUDE.md' });
  }

  // 2 — required-sections ----------------------------------------------------
  if (active('required-sections') && claudeMd !== null) {
    const required = byId.get('required-sections').sections[tier] ?? [];
    const headings = h2Headings(claudeMd);
    for (const want of required) {
      const wantText = want.replace(/^##\s+/, '');
      const hit = headings.some((h) => h.text === wantText || h.text.startsWith(`${wantText} `));
      if (!hit) add('required-sections', `CLAUDE.md is missing the "${want}" section.`, { path: 'CLAUDE.md' });
    }
  }

  // 3 — invariants-have-enforcers -------------------------------------------
  if (active('invariants-have-enforcers') && claudeMd !== null) {
    const bullets = bulletsUnderSection(claudeMd, 'Core Invariants');
    for (const b of bullets) {
      if (!/\*\([^)]+\)\*\s*$/.test(b.text.trim())) {
        const preview = b.text.trim().replace(/\s+/g, ' ').slice(0, 70);
        add(
          'invariants-have-enforcers',
          `Core Invariants bullet has no *(enforcer)* attribution: "${preview}${b.text.length > 70 ? '…' : ''}"`,
          { path: `CLAUDE.md:${b.line}` },
        );
      }
    }
  }

  // 4 — guardrails-valid -----------------------------------------------------
  let guardrails = null;
  if (active('guardrails-valid')) {
    const gPath = rel('.claude', 'guardrails.json');
    const res = readJson(gPath);
    if (!res.ok && res.missing) {
      add('guardrails-valid', '.claude/guardrails.json is missing — every fleet-ops hook is inert in this project.', {
        path: '.claude/guardrails.json',
      });
    } else if (!res.ok) {
      add('guardrails-valid', `.claude/guardrails.json does not parse: ${res.error}`, {
        path: '.claude/guardrails.json',
      });
    } else {
      guardrails = res.value;
      const schemaRes = readJson(SCHEMA_PATH);
      if (!schemaRes.ok) {
        add('guardrails-valid', `guardrails schema could not be loaded from ${norm(SCHEMA_PATH)} — structural check skipped.`);
      } else {
        const errors = [];
        validateAgainstSchema(guardrails, schemaRes.value, '', errors);
        for (const e of errors) {
          add('guardrails-valid', `.claude/guardrails.json ${e}`, { path: '.claude/guardrails.json' });
        }
      }
      if (guardrails.contractVersion !== contractVersion) {
        add(
          'guardrails-valid',
          `contractVersion "${guardrails.contractVersion}" does not match the current contract (${contractVersion}) — project is pinned to an older contract.`,
          { severity: 'warning', path: '.claude/guardrails.json' },
        );
      }
    }
  }

  // 5 — verify-commands-resolve ---------------------------------------------
  const pkg = readJson(rel('package.json'));
  const pkgScripts = pkg.ok && pkg.value && typeof pkg.value.scripts === 'object' ? pkg.value.scripts : {};
  if (active('verify-commands-resolve') && guardrails) {
    const cmds = [];
    const v = guardrails.verify ?? {};
    if (typeof v.typecheck === 'string') cmds.push(['verify.typecheck', v.typecheck]);
    if (typeof v.test === 'string') cmds.push(['verify.test', v.test]);
    if (typeof v.e2e?.command === 'string') cmds.push(['verify.e2e.command', v.e2e.command]);
    const l = guardrails.lint ?? {};
    if (typeof l.default === 'string') cmds.push(['lint.default', l.default]);
    (Array.isArray(l.overrides) ? l.overrides : []).forEach((o, i) => {
      if (typeof o?.command === 'string') cmds.push([`lint.overrides[${i}].command`, o.command]);
    });
    for (const [key, cmd] of cmds) {
      const reason = resolveCommand(cmd, root, pkgScripts);
      if (reason) {
        add('verify-commands-resolve', `${key}: ${reason} (command: ${cmd})`, { path: '.claude/guardrails.json' });
      }
    }
  }

  // 6 — port-wiring ----------------------------------------------------------
  if (active('port-wiring')) {
    const fleet = loadFleet();
    const entry = fleetEntryFor(fleet, root);
    const { dev, e2e } = portsOf(entry);
    if (entry && dev != null) {
      for (const scriptName of ['dev', 'start']) {
        const script = pkgScripts[scriptName];
        if (typeof script !== 'string') continue; // start is optional; dev absent = nothing to pin
        if (!script.includes(`--port ${dev}`) && !script.includes(`--port=${dev}`) && !script.includes(`-p ${dev}`)) {
          add('port-wiring', `package.json "${scriptName}" does not pin the allocated dev port ${dev}: ${script}`, {
            path: 'package.json',
          });
        }
      }
      if (!('dev' in pkgScripts)) {
        add('port-wiring', `fleet.json allocates dev port ${dev} but package.json has no "dev" script.`, {
          path: 'package.json',
        });
      }
    }
    if (entry && e2e != null) {
      const configs = listFiles(root).filter((f) => /^playwright.*\.config\.(m|c)?[jt]s$/.test(f));
      for (const cfg of configs) {
        const text = readText(rel(cfg)) ?? '';
        if (!text.includes(String(e2e))) {
          add('port-wiring', `${cfg} never mentions the allocated e2e port ${e2e}.`, { path: cfg });
        }
      }
    }
  }

  // 7 — no-legacy-hook-wiring -----------------------------------------------
  if (active('no-legacy-hook-wiring')) {
    const sPath = rel('.claude', 'settings.json');
    const res = readJson(sPath);
    if (res.ok && res.value && typeof res.value === 'object' && res.value.hooks) {
      const blob = norm(JSON.stringify(res.value.hooks));
      const seen = new Set();
      const re = /\.claude\/hooks\/([A-Za-z0-9_.-]+\.mjs)/g;
      let m;
      while ((m = re.exec(blob)) !== null) seen.add(m[1]);
      for (const file of [...seen].sort()) {
        const target = rel('.claude', 'hooks', file);
        const head = (readText(target) ?? '').split(/\r?\n/).slice(0, 5).join('\n');
        if (head.includes('fleet-ops-template:')) continue;
        add(
          'no-legacy-hook-wiring',
          `.claude/settings.json wires a project-local hook (.claude/hooks/${file}) — superseded by the plugin's lifecycle hooks; both would fire.`,
          { path: `.claude/hooks/${file}` },
        );
      }
    }
  }

  // 8 — no-skill-shadowing ---------------------------------------------------
  const skillsDir = rel('.claude', 'skills');
  const skillDirs = listDirs(skillsDir);
  if (active('no-skill-shadowing')) {
    const reserved = new Set(byId.get('no-skill-shadowing').reserved ?? []);
    for (const name of skillDirs) {
      if (reserved.has(name)) {
        add('no-skill-shadowing', `.claude/skills/${name}/ shadows the toolkit plugin skill "${name}".`, {
          path: `.claude/skills/${name}`,
        });
      }
    }
  }

  // 9 — no-stale-file-refs ---------------------------------------------------
  if (active('no-stale-file-refs')) {
    const sources = [];
    if (claudeMd !== null) sources.push(['CLAUDE.md', claudeMd]);
    for (const name of skillDirs) {
      const p = path.join(skillsDir, name, 'SKILL.md');
      const text = readText(p);
      if (text !== null) sources.push([`.claude/skills/${name}/SKILL.md`, text]);
    }
    for (const [srcName, text] of sources) {
      for (const ref of extractPathRefs(text, root)) {
        if (!exists(path.resolve(root, ref))) {
          add('no-stale-file-refs', `${srcName} references \`${ref}\`, which does not exist.`, { path: srcName });
        }
      }
    }
  }

  // 10 — gitignore-stanza ----------------------------------------------------
  if (active('gitignore-stanza')) {
    const gi = readText(rel('.gitignore'));
    if (gi === null) {
      add('gitignore-stanza', '.gitignore is missing — .claude/ is not handled deliberately.', { path: '.gitignore' });
    } else {
      const lines = gi
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#'));
      const claudeLines = lines.filter((l) => l.replace(/^!/, '').startsWith('.claude'));
      const ignores = claudeLines.filter((l) => !l.startsWith('!'));
      const reincludes = claudeLines.filter((l) => l.startsWith('!'));
      if (claudeLines.length === 0) {
        add('gitignore-stanza', '.gitignore never mentions .claude — local state and capability sentinels are committable.', {
          path: '.gitignore',
        });
      } else if (ignores.length === 0) {
        add('gitignore-stanza', '.gitignore only re-includes .claude paths without ignoring anything — the stanza is incomplete.', {
          path: '.gitignore',
        });
      } else {
        const allowlist = ignores.some((l) => /^\.claude\/\*{1,2}$/.test(l));
        if (allowlist) {
          if (!reincludes.some((l) => l === '!.claude/guardrails.json')) {
            add(
              'gitignore-stanza',
              '.gitignore uses the .claude/* allowlist but never re-includes !.claude/guardrails.json — the hooks’ parameter file would be untracked.',
              { path: '.gitignore' },
            );
          }
          const unignoresAll = reincludes.some((l) => /^!\.claude\/?\*?$/.test(l));
          const stateReincluded = unignoresAll || reincludes.some((l) => l.startsWith('!.claude/.state'));
          if (stateReincluded) {
            add('gitignore-stanza', '.gitignore re-includes .claude/.state — machine-local state would be committed.', {
              path: '.gitignore',
            });
          }
          const sentinelReincluded = unignoresAll || reincludes.some((l) => /-allowed/.test(l));
          if (sentinelReincluded) {
            add(
              'gitignore-stanza',
              '.gitignore re-includes a .claude/*-allowed sentinel — a committed sentinel is a permanently open guard.',
              { path: '.gitignore' },
            );
          }
        }
      }
    }
  }

  // 11 — no-stray-sentinels --------------------------------------------------
  if (active('no-stray-sentinels')) {
    for (const f of listFiles(rel('.claude'))) {
      if (/-allowed$/.test(f)) {
        add('no-stray-sentinels', `.claude/${f} is a live capability sentinel left on disk — the guard it gates is open.`, {
          path: `.claude/${f}`,
        });
      }
    }
  }

  // 12 — skills-registry-consistency ----------------------------------------
  if (active('skills-registry-consistency') && claudeMd !== null) {
    for (const name of skillDirs) {
      if (!claudeMd.includes(name)) {
        add('skills-registry-consistency', `.claude/skills/${name}/ exists but is never mentioned in CLAUDE.md.`, {
          path: `.claude/skills/${name}`,
        });
      }
    }
    const mentioned = new Set();
    const re = /\.claude\/skills\/([A-Za-z0-9_.-]+)/g;
    let m;
    while ((m = re.exec(norm(claudeMd))) !== null) mentioned.add(m[1]);
    for (const name of mentioned) {
      if (!isDir(path.join(skillsDir, name))) {
        add('skills-registry-consistency', `CLAUDE.md points at .claude/skills/${name}, which does not exist.`, {
          path: 'CLAUDE.md',
        });
      }
    }
  }

  // 13 — agent-name-collisions ----------------------------------------------
  if (active('agent-name-collisions')) {
    const reserved = new Set(byId.get('agent-name-collisions').reserved ?? []);
    for (const f of listFiles(rel('.claude', 'agents'))) {
      if (!f.endsWith('.md')) continue;
      const base = f.slice(0, -3);
      if (reserved.has(base)) {
        add('agent-name-collisions', `.claude/agents/${f} collides with the toolkit plugin agent "${base}".`, {
          path: `.claude/agents/${f}`,
        });
      }
    }
  }

  // 14 — skill-frontmatter-hygiene ------------------------------------------
  if (active('skill-frontmatter-hygiene')) {
    for (const name of skillDirs) {
      const p = path.join(skillsDir, name, 'SKILL.md');
      const text = readText(p);
      const relPath = `.claude/skills/${name}/SKILL.md`;
      if (text === null) {
        add('skill-frontmatter-hygiene', `.claude/skills/${name}/ has no SKILL.md.`, { path: relPath });
        continue;
      }
      const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
      if (!fm) {
        add('skill-frontmatter-hygiene', `${relPath} has no frontmatter block.`, { path: relPath });
      } else {
        for (const key of ['name', 'description']) {
          if (!new RegExp(`^${key}\\s*:\\s*\\S`, 'm').test(fm[1])) {
            add('skill-frontmatter-hygiene', `${relPath} frontmatter is missing "${key}".`, { path: relPath });
          }
        }
      }
      const body = fm ? text.slice(fm[0].length) : text;
      const bodyLines = body.split(/\r?\n/).length;
      if (bodyLines >= 500) {
        add('skill-frontmatter-hygiene', `${relPath} body is ${bodyLines} lines (limit 500) — split reference material out.`, {
          path: relPath,
        });
      }
    }
  }

  // 15 — issue-tracker-config ------------------------------------------------
  if (active('issue-tracker-config')) {
    const p = rel('.claude', 'issue-tracker.json');
    if (exists(p)) {
      const res = readJson(p);
      if (!res.ok) {
        add('issue-tracker-config', `.claude/issue-tracker.json does not parse: ${res.error}`, {
          path: '.claude/issue-tracker.json',
        });
      } else if (typeof res.value?.repo !== 'string' || !res.value.repo.trim()) {
        add('issue-tracker-config', '.claude/issue-tracker.json has no "repo" — issues would be filed against the CLI default.', {
          path: '.claude/issue-tracker.json',
        });
      }
    }
  }

  return findings;
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.project) {
    console.log(USAGE);
    process.exit(args.help ? 0 : 2);
  }

  const root = path.resolve(args.project);
  if (!isDir(root)) {
    console.error(`validate-contract: not a directory: ${norm(root)}`);
    process.exit(2);
  }

  const contractRes = readJson(path.join(STANDARDS, 'contract.v1.json'));
  if (!contractRes.ok) {
    console.error(`validate-contract: cannot load contract.v1.json (${contractRes.error ?? 'missing'})`);
    process.exit(2);
  }
  const contract = contractRes.value;
  const contractVersion = (readText(path.join(STANDARDS, 'CONTRACT_VERSION')) ?? contract.contractVersion ?? '').trim();

  let tier = args.tier;
  if (tier && !['full', 'light'].includes(tier)) {
    console.error(`validate-contract: unknown tier "${tier}" (expected full|light)`);
    process.exit(2);
  }
  if (!tier) {
    const entry = fleetEntryFor(loadFleet(), root);
    const fromFleet = entry?.tier;
    tier = ['full', 'light'].includes(fromFleet) ? fromFleet : 'full';
  }

  const findings = run(root, tier, contract, contractVersion);
  const violations = findings.filter((f) => f.severity === 'violation');
  const warnings = findings.filter((f) => f.severity === 'warning');

  if (args.json) {
    console.log(
      JSON.stringify(
        { project: norm(root), tier, contractVersion, findings: [...violations, ...warnings] },
        null,
        2,
      ),
    );
  } else {
    console.log(`fleet-ops contract v${contractVersion} — ${norm(root)} (tier: ${tier})`);
    console.log('');
    if (findings.length === 0) {
      console.log('  clean — no findings.');
    } else {
      let n = 0;
      for (const group of [
        ['VIOLATION', violations],
        ['WARNING', warnings],
      ]) {
        for (const f of group[1]) {
          n += 1;
          console.log(`  ${String(n).padStart(2)}. [${group[0]}] ${f.id}`);
          console.log(`      ${f.message}`);
          if (f.path) console.log(`      → ${f.path}`);
        }
      }
      console.log('');
      console.log(`  ${violations.length} violation(s), ${warnings.length} warning(s).`);
    }
  }

  process.exit(violations.length ? 2 : warnings.length ? 1 : 0);
}

main();
