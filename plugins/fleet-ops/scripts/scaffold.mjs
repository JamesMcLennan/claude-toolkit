#!/usr/bin/env node
// fleet-ops project scaffolder — the deterministic half of `new-project`.
//
//   node scaffold.mjs --path <dir> [--name <slug>] [--tier full|light]
//                     [--adopt] [--write-missing] [--no-fleet]
//
// Greenfield (default): instantiate the contract files from standards/templates/, register the
// project on the fleet, then validate. TODO markers are left in CLAUDE.md on purpose — filling
// them is the interview's job (skills/new-project), not this script's.
//
// --adopt (brownfield): inspect an existing repo and REPORT what is already there. Writes nothing
// unless --write-missing is also passed, and even then only files that do not exist
// (.claude/guardrails.json, the .gitignore stanza). CLAUDE.md is never written in adopt mode —
// folding existing project context into it is a judgment call, not a file copy.
//
// stdout is always a single JSON object (report + validator findings); progress goes to stderr.
// Exit code is the validator's: 0 clean, 1 warnings only, 2 violations.
//
// Node stdlib only, no npm deps, Windows-safe (no shell, forward-slash normalisation on output).

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATES = path.join(HERE, '..', 'standards', 'templates');
const VALIDATOR = path.join(HERE, 'validate-contract.mjs');
const FLEET = path.join(HERE, 'fleet.mjs');

const USAGE = `Usage: node scaffold.mjs --path <dir> [--name <slug>] [--tier full|light]
                          [--adopt] [--write-missing] [--no-fleet]

  --path           target repository root (created when missing, greenfield only)
  --name           project slug (default: basename of --path)
  --tier           full (default) | light
  --adopt          brownfield: report what exists, write nothing
  --write-missing  with --adopt: also write files that do not exist yet (never CLAUDE.md)
  --no-fleet       skip fleet registration

stdout: one JSON object. Exit: 0 clean, 1 warnings only, 2 violations.`;

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

const norm = (p) => String(p).replace(/\\/g, '/');

const readText = (p) => {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch {
    return null;
  }
};

const statOf = (p) => {
  try {
    return fs.statSync(p);
  } catch {
    return null;
  }
};

const isFile = (p) => Boolean(statOf(p)?.isFile());
const isDir = (p) => Boolean(statOf(p)?.isDirectory());
const exists = (p) => statOf(p) !== null;

const readJson = (p) => {
  const raw = readText(p);
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return { __parseError: true };
  }
};

const listEntries = (p) => {
  try {
    return fs.readdirSync(p, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
};

const SKIP_DIRS = new Set([
  'node_modules', '.git', '.next', 'dist', 'build', 'out', 'coverage',
  'target', 'vendor', '.venv', 'venv', '__pycache__', '.turbo', '.cache',
]);

/** Bounded walk: relative paths of entries matching `test`, depth-limited and capped. */
function walk(root, test, { maxDepth = 3, cap = 25 } = {}) {
  const hits = [];
  const visit = (dir, depth, prefix) => {
    if (depth > maxDepth || hits.length >= cap) return;
    for (const e of listEntries(dir)) {
      if (hits.length >= cap) return;
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        if (test(rel, true)) hits.push(rel);
        visit(path.join(dir, e.name), depth + 1, rel);
      } else if (test(rel, false)) {
        hits.push(rel);
      }
    }
  };
  visit(root, 0, '');
  return hits;
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const out = { path: null, name: null, tier: 'full', adopt: false, writeMissing: false, fleet: true };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--path') out.path = argv[++i];
    else if (a.startsWith('--path=')) out.path = a.slice(7);
    else if (a === '--name') out.name = argv[++i];
    else if (a.startsWith('--name=')) out.name = a.slice(7);
    else if (a === '--tier') out.tier = argv[++i];
    else if (a.startsWith('--tier=')) out.tier = a.slice(7);
    else if (a === '--adopt') out.adopt = true;
    else if (a === '--write-missing') out.writeMissing = true;
    else if (a === '--no-fleet') out.fleet = false;
    else if (a === '-h' || a === '--help') out.help = true;
    else if (!a.startsWith('-') && out.path === null) out.path = a;
    else out.unknown = a;
  }
  return out;
}

function die(msg) {
  console.error(`scaffold: ${msg}`);
  process.exit(2);
}

// ---------------------------------------------------------------------------
// write primitives — every one records what it did and never clobbers
// ---------------------------------------------------------------------------

function makeRecorder() {
  const actions = [];
  const warnings = [];
  return {
    actions,
    warnings,
    did: (action, target, detail) => actions.push({ action, path: norm(target), ...(detail ? { detail } : {}) }),
    warn: (message) => warnings.push(message),
  };
}

/** Writes only when the target is absent. Returns true when it wrote. */
function writeIfAbsent(rec, target, content, label) {
  if (exists(target)) {
    rec.did('skipped', label, 'already exists — left untouched');
    return false;
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
  rec.did('created', label);
  return true;
}

/**
 * Appends the .claude gitignore stanza unless it is already handled. Idempotent on the stanza's
 * first line; also a no-op when the repo already ignores `.claude/*` some other way (the contract
 * accepts either the allowlist stanza or a deliberate blanket ignore).
 */
function appendGitignoreStanza(rec, root) {
  const stanza = readText(path.join(TEMPLATES, 'gitignore-stanza.txt'));
  if (stanza === null) {
    rec.warn('gitignore-stanza.txt template is missing — .gitignore left alone.');
    return;
  }
  const marker = stanza.split(/\r?\n/).find((l) => l.trim())?.trim() ?? '';
  const target = path.join(root, '.gitignore');
  const current = readText(target);

  if (current === null) {
    fs.writeFileSync(target, stanza.endsWith('\n') ? stanza : `${stanza}\n`, 'utf8');
    rec.did('created', '.gitignore', 'wrote the .claude allowlist stanza');
    return;
  }
  const lines = current.split(/\r?\n/).map((l) => l.trim());
  if (marker && lines.includes(marker)) {
    rec.did('skipped', '.gitignore', 'stanza already present');
    return;
  }
  if (lines.some((l) => /^\.claude\/?\*{0,2}$/.test(l))) {
    rec.did('skipped', '.gitignore', '.claude is already handled by an existing rule');
    return;
  }
  const sep = current.endsWith('\n\n') ? '' : current.endsWith('\n') ? '\n' : '\n\n';
  fs.appendFileSync(target, `${sep}${stanza.endsWith('\n') ? stanza : `${stanza}\n`}`, 'utf8');
  rec.did('appended', '.gitignore', 'appended the .claude allowlist stanza');
}

/** guardrails.json from template with `project` set to the slug. Never overwrites. */
function writeGuardrails(rec, root, name) {
  const raw = readText(path.join(TEMPLATES, 'guardrails.json.template'));
  if (raw === null) {
    rec.warn('guardrails.json.template is missing — .claude/guardrails.json not written.');
    return;
  }
  let doc;
  try {
    doc = JSON.parse(raw);
  } catch (err) {
    rec.warn(`guardrails.json.template does not parse (${err.message}) — not written.`);
    return;
  }
  doc.project = name;
  writeIfAbsent(rec, path.join(root, '.claude', 'guardrails.json'), `${JSON.stringify(doc, null, 2)}\n`, '.claude/guardrails.json');
}

// ---------------------------------------------------------------------------
// fleet registration
// ---------------------------------------------------------------------------

function registerFleet(rec, root, name, tier) {
  if (!isFile(FLEET)) {
    rec.warn(`fleet.mjs not found at ${norm(FLEET)} — project not registered on the fleet.`);
    return null;
  }
  // light tier is registered without a port allocation: spikes and archives do not run dev servers
  // concurrently with the fleet, so burning a port block on them is waste.
  const args = [FLEET, 'add', '--name', name, '--path', root, '--tier', tier];
  if (tier === 'full') args.push('--ports', 'auto');
  const r = spawnSync(process.execPath, args, { encoding: 'utf8', windowsHide: true });
  if (r.error) {
    rec.warn(`fleet registration failed to launch: ${r.error.message}`);
    return null;
  }
  if (r.status !== 0) {
    rec.warn(`fleet registration exited ${r.status}: ${(r.stderr || r.stdout || '').trim().split(/\r?\n/)[0] ?? ''}`);
    return null;
  }
  rec.did('registered', 'fleet.json', `${name} (tier ${tier}${tier === 'full' ? ', ports auto' : ', no ports'})`);
  try {
    return JSON.parse(r.stdout);
  } catch {
    return { raw: (r.stdout || '').trim() };
  }
}

// ---------------------------------------------------------------------------
// brownfield detection
// ---------------------------------------------------------------------------

const LOCKFILES = [
  ['package-lock.json', 'npm'], ['npm-shrinkwrap.json', 'npm'], ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'], ['bun.lockb', 'bun'], ['bun.lock', 'bun'], ['Cargo.lock', 'cargo'],
  ['poetry.lock', 'poetry'], ['uv.lock', 'uv'], ['Pipfile.lock', 'pipenv'], ['go.sum', 'go'],
  ['Gemfile.lock', 'bundler'], ['composer.lock', 'composer'],
];

const TESTING_CONFIG = /^(vitest|jest|playwright|cypress|karma|ava|mocha|vite)[.\-\w]*\.config\.(m|c)?[jt]s$/i;
const TESTING_FILE = /^(\.mocharc\.\w+|jest\.config\.json|pytest\.ini|tox\.ini|phpunit\.xml(\.dist)?)$/i;

/** Which package.json scripts look like which gate. Reported, never assumed. */
function classifyScripts(scripts) {
  const out = { dev: [], typecheck: [], test: [], e2e: [], lint: [] };
  for (const [name, cmd] of Object.entries(scripts)) {
    const c = String(cmd);
    const n = name.toLowerCase();
    if (/e2e|playwright|cypress/.test(n) || /playwright|cypress/.test(c)) out.e2e.push(name);
    else if (/^(typecheck|type-check|types|tsc)$/.test(n) || /tsc\b[^|&]*--noEmit/.test(c)) out.typecheck.push(name);
    else if (/^lint|lint$|format:check/.test(n) || /\b(eslint|biome|ruff|oxlint)\b/.test(c)) out.lint.push(name);
    else if (/^(test|tests|spec)([:\-]|$)/.test(n) || /\b(vitest|jest|mocha|ava|pytest|go test|cargo test)\b/.test(c)) out.test.push(name);
    else if (/^(dev|start|serve)$/.test(n)) out.dev.push(name);
  }
  return out;
}

function detectClaudeDir(root) {
  const dir = path.join(root, '.claude');
  if (!isDir(dir)) return { present: false };
  const out = { present: true, entries: [], skills: [], agents: [], sentinels: [] };
  for (const e of listEntries(dir)) {
    out.entries.push(e.isDirectory() ? `${e.name}/` : e.name);
    if (e.isFile() && /-allowed$/.test(e.name)) out.sentinels.push(e.name);
  }
  out.skills = listEntries(path.join(dir, 'skills')).filter((e) => e.isDirectory()).map((e) => e.name);
  out.agents = listEntries(path.join(dir, 'agents')).filter((e) => e.isFile() && e.name.endsWith('.md')).map((e) => e.name);
  return out;
}

function detectGitRemotes(root) {
  const r = spawnSync('git', ['-C', root, 'remote', '-v'], { encoding: 'utf8', windowsHide: true });
  if (r.error || r.status !== 0) return [];
  const seen = new Map();
  for (const line of (r.stdout || '').split(/\r?\n/)) {
    const m = /^(\S+)\s+(\S+)\s+\((fetch|push)\)$/.exec(line.trim());
    if (m && !seen.has(m[1])) seen.set(m[1], m[2]);
  }
  return [...seen].map(([name, url]) => ({ name, url }));
}

function detectContextDoc(root, filename) {
  const p = path.join(root, filename);
  const text = readText(p);
  if (text === null) return { exists: false };
  const lines = text.split(/\r?\n/);
  const heading = lines.find((l) => /^#{1,6}\s+\S/.test(l));
  return {
    exists: true,
    lines: lines.length,
    firstHeading: heading ? heading.replace(/^#{1,6}\s+/, '').trim() : null,
  };
}

function detectBrownfield(root) {
  const pkg = readJson(path.join(root, 'package.json'));
  const pkgOk = pkg && !pkg.__parseError;
  const scripts = pkgOk && pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};

  return {
    claudeMd: detectContextDoc(root, 'CLAUDE.md'),
    agentsMd: detectContextDoc(root, 'AGENTS.md'),
    packageJson: pkg === null
      ? { exists: false }
      : pkg.__parseError
        ? { exists: true, parseError: true }
        : { exists: true, name: pkg.name ?? null, scripts, looksLike: classifyScripts(scripts) },
    lockfile: LOCKFILES.filter(([f]) => isFile(path.join(root, f))).map(([f, kind]) => ({ file: f, manager: kind })),
    testingConfigs: listEntries(root)
      .filter((e) => e.isFile() && (TESTING_CONFIG.test(e.name) || TESTING_FILE.test(e.name)))
      .map((e) => e.name),
    schemaArtifacts: {
      prismaDir: isDir(path.join(root, 'prisma')),
      drizzleDir: isDir(path.join(root, 'drizzle')),
      migrationDirs: walk(root, (rel, dir) => dir && /(^|\/)migrations?$/i.test(rel), { maxDepth: 3, cap: 10 }),
      sqlFiles: walk(root, (rel, dir) => !dir && /\.sql$/i.test(rel), { maxDepth: 3, cap: 15 }),
    },
    claudeDir: detectClaudeDir(root),
    gitRemotes: detectGitRemotes(root),
    gitignore: { exists: isFile(path.join(root, '.gitignore')) },
  };
}

// ---------------------------------------------------------------------------
// validation
// ---------------------------------------------------------------------------

function validate(root, tier) {
  if (!isFile(VALIDATOR)) {
    return { exitCode: 2, error: `validate-contract.mjs not found at ${norm(VALIDATOR)}`, findings: [] };
  }
  const r = spawnSync(process.execPath, [VALIDATOR, root, '--json', '--tier', tier], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (r.error) return { exitCode: 2, error: r.error.message, findings: [] };
  let parsed = null;
  try {
    parsed = JSON.parse(r.stdout);
  } catch {
    /* fall through */
  }
  return {
    exitCode: r.status ?? 2,
    ...(parsed ?? { findings: [], error: (r.stderr || r.stdout || '').trim() }),
  };
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    process.exit(0);
  }
  if (!args.path) die(`--path is required.\n\n${USAGE}`);
  if (!['full', 'light'].includes(args.tier)) die(`unknown tier "${args.tier}" (expected full|light)`);

  const root = path.resolve(args.path);
  const name = (args.name || path.basename(root)).trim();
  if (!name) die('could not derive a project name — pass --name');

  const rec = makeRecorder();
  let adoptReport = null;

  if (args.adopt) {
    if (!isDir(root)) die(`--adopt needs an existing directory: ${norm(root)}`);
    adoptReport = detectBrownfield(root);
    if (args.writeMissing) {
      writeGuardrails(rec, root, name);
      appendGitignoreStanza(rec, root);
      rec.did('skipped', 'CLAUDE.md', 'adopt mode never writes CLAUDE.md — existing context is folded in by the interview');
      if (args.fleet) registerFleet(rec, root, name, args.tier);
    } else {
      rec.did('inspected', root, 'adopt without --write-missing: nothing written');
    }
  } else {
    if (!exists(root)) {
      fs.mkdirSync(root, { recursive: true });
      rec.did('created', root, 'target directory');
    } else if (!isDir(root)) {
      die(`--path exists and is not a directory: ${norm(root)}`);
    }
    const claudeTemplate = readText(path.join(TEMPLATES, 'CLAUDE.md.template'));
    if (claudeTemplate === null) rec.warn('CLAUDE.md.template is missing — CLAUDE.md not written.');
    else writeIfAbsent(rec, path.join(root, 'CLAUDE.md'), claudeTemplate, 'CLAUDE.md');

    writeGuardrails(rec, root, name);

    const settingsTemplate = readText(path.join(TEMPLATES, 'settings.json.template'));
    if (settingsTemplate === null) rec.warn('settings.json.template is missing — .claude/settings.json not written.');
    else writeIfAbsent(rec, path.join(root, '.claude', 'settings.json'), settingsTemplate, '.claude/settings.json');

    appendGitignoreStanza(rec, root);
    if (args.fleet) registerFleet(rec, root, name, args.tier);
    else rec.did('skipped', 'fleet.json', '--no-fleet');
  }

  const contract = validate(root, args.tier);

  const report = {
    mode: args.adopt ? 'adopt' : 'greenfield',
    project: name,
    path: norm(root),
    tier: args.tier,
    actions: rec.actions,
    warnings: rec.warnings,
    ...(adoptReport ? { detected: adoptReport } : {}),
    contract,
  };
  console.log(JSON.stringify(report, null, 2));

  const v = (contract.findings ?? []).filter((f) => f.severity === 'violation').length;
  const w = (contract.findings ?? []).length - v;
  console.error(`scaffold: ${report.mode} ${name} → ${norm(root)} — contract ${v} violation(s), ${w} warning(s).`);
  process.exit(contract.exitCode);
}

main();
