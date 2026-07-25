#!/usr/bin/env node
// fleet-ops fleet registry CLI.
//
//   node fleet.mjs list
//   node fleet.mjs get <nameOrPath>
//   node fleet.mjs next-ports
//   node fleet.mjs add --name <n> --path <p> --tier <full|light> [--ports auto|<devPort>]
//
// Reads and writes the personal machine registry at ~/.claude/fleet.json — the list of projects
// on this machine, their contract tier, and their allocated local port block. The registry is
// personal and lives OUTSIDE this repo; nothing here embeds its contents.
//
// Node stdlib only — no npm deps — so it runs from any project regardless of what is installed
// there. Every path comparison is done in normalised forward-slash form, so Windows and POSIX
// spellings of the same directory match.
//
// Env: FLEET_JSON overrides the registry path (used by tests).
//
// Exit codes: 0 = success, 1 = error (missing registry, not found, duplicate, collision).

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

// ---------------------------------------------------------------------------
// constants
// ---------------------------------------------------------------------------

/** Ports are allocated in thousand-blocks: dev = x000, e2e = x001 (a range where per-worker). */
const BLOCK = 1000;

/** First block handed out on an empty fleet. Below this, collisions with common services. */
const FIRST_BLOCK = 3000;

/** Browsers and several dev servers refuse port 6000 outright (X11 unsafe-port list). */
const SKIPPED_BLOCKS = new Set([6000]);

/** Sanity ceiling — a fleet this large means something else is wrong. */
const MAX_BLOCK = 60000;

const DEFAULT_PORT_RULE_NOTE =
  'Ports are allocated one thousand-block per project: dev = x000, E2E = x001 (a range when a ' +
  'suite runs per-worker servers). The 6000 block is permanently skipped (X11 unsafe-port list). ' +
  'A new project gets the next free block.';

const TIERS = ['full', 'light'];

// ---------------------------------------------------------------------------
// small helpers
// ---------------------------------------------------------------------------

/** Windows-safe comparison form: absolute, forward slashes, lowercased, no trailing slash. */
const normPath = (p) =>
  path
    .resolve(String(p))
    .replace(/\\/g, '/')
    .toLowerCase()
    .replace(/\/+$/, '');

const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

function registryPath() {
  const override = process.env.FLEET_JSON;
  if (typeof override === 'string' && override.trim() !== '') return path.resolve(override.trim());
  return path.join(os.homedir(), '.claude', 'fleet.json');
}

/**
 * Reads the registry. Tolerates the same shapes the contract validator tolerates:
 * `{ projects: [...] }` (canonical), a bare array, or a map of slug -> entry.
 * Returns { present, file, raw, entries, canonical }.
 */
function loadRegistry() {
  const file = registryPath();
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return { present: false, file, raw: null, entries: [], canonical: false };
  }

  let value;
  try {
    value = JSON.parse(text);
  } catch (err) {
    fail(`fleet.json at ${file} is not valid JSON: ${err.message}`);
  }

  if (Array.isArray(value)) {
    return { present: true, file, raw: value, entries: value, canonical: false };
  }
  if (value && typeof value === 'object' && Array.isArray(value.projects)) {
    return { present: true, file, raw: value, entries: value.projects, canonical: true };
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, e]) => e && typeof e === 'object' && !Array.isArray(e))
      .map(([name, e]) => ({ name, ...e }));
    return { present: true, file, raw: value, entries, canonical: false };
  }

  return fail(`fleet.json at ${file} has an unrecognised shape (expected an object or an array).`);
}

/** Mirrors the validator's tolerance for where ports live on an entry. */
function portsOf(entry) {
  if (!entry || typeof entry !== 'object') return { dev: null, e2e: null };
  const dev = entry.dev ?? entry.devPort ?? entry.ports?.dev ?? null;
  const e2e = entry.e2e ?? entry.e2ePort ?? entry.ports?.e2e ?? null;
  return { dev: typeof dev === 'number' ? dev : null, e2e };
}

const blockOf = (port) => Math.floor(port / BLOCK) * BLOCK;

/** Every thousand-block already spoken for by a dev port or any e2e port. */
function takenBlocks(entries) {
  const taken = new Set();
  for (const entry of entries) {
    const { dev, e2e } = portsOf(entry);
    if (typeof dev === 'number') taken.add(blockOf(dev));
    if (typeof e2e === 'number') taken.add(blockOf(e2e));
    if (Array.isArray(e2e)) {
      for (const p of e2e) if (typeof p === 'number') taken.add(blockOf(p));
    }
  }
  return taken;
}

/**
 * The next free thousand-block: max existing dev-block + 1000, then walked forward past the
 * permanently-skipped 6000 block and past any block already taken. Pure — allocates nothing.
 */
function nextPorts(entries) {
  const taken = takenBlocks(entries);
  const devBlocks = entries
    .map((e) => portsOf(e).dev)
    .filter((d) => typeof d === 'number')
    .map(blockOf);

  let candidate = devBlocks.length === 0 ? FIRST_BLOCK : Math.max(...devBlocks) + BLOCK;
  if (candidate < FIRST_BLOCK) candidate = FIRST_BLOCK;

  while (candidate <= MAX_BLOCK && (SKIPPED_BLOCKS.has(candidate) || taken.has(candidate))) {
    candidate += BLOCK;
  }
  if (candidate > MAX_BLOCK) {
    return fail(`No free port block below ${MAX_BLOCK}. Reclaim a block before adding a project.`);
  }
  return { dev: candidate, e2e: candidate + 1 };
}

/**
 * 2-space JSON, with port ranges and the ports object kept on one line — the house style of the
 * registry, so an `add` produces a one-line diff rather than reflowing every existing entry.
 */
function formatRegistry(data) {
  let out = JSON.stringify(data, null, 2);
  out = out.replace(/\[[\s\d,]*\]/g, (m) => {
    const nums = m.match(/\d+/g);
    return nums ? `[${nums.join(', ')}]` : m;
  });
  out = out.replace(
    /\{\n\s*("dev": \d+),\n\s*("e2e": (?:\[[\d, ]*\]|\d+))\n\s*\}/g,
    '{ $1, $2 }'
  );
  return `${out}\n`;
}

// ---------------------------------------------------------------------------
// commands
// ---------------------------------------------------------------------------

function cmdList() {
  const reg = loadRegistry();
  if (!reg.present) {
    return fail(
      `No fleet registry at ${reg.file}.\n` +
        `Create one with: node fleet.mjs add --name <n> --path <p> --tier full --ports auto`
    );
  }
  if (reg.entries.length === 0) {
    console.log('Fleet registry is empty.');
    return;
  }

  const rows = reg.entries.map((e) => {
    const { dev } = portsOf(e);
    return {
      name: String(e.name ?? '(unnamed)'),
      tier: String(e.tier ?? 'full'),
      dev: typeof dev === 'number' ? String(dev) : '-',
      path: String(e.path ?? e.root ?? e.dir ?? '-'),
    };
  });

  const header = { name: 'NAME', tier: 'TIER', dev: 'DEV', path: 'PATH' };
  const width = (key) =>
    Math.max(header[key].length, ...rows.map((r) => r[key].length));
  const w = { name: width('name'), tier: width('tier'), dev: width('dev') };
  const line = (r) =>
    `${r.name.padEnd(w.name)}  ${r.tier.padEnd(w.tier)}  ${r.dev.padEnd(w.dev)}  ${r.path}`;

  console.log(line(header));
  for (const r of rows) console.log(line(r));
}

function cmdGet(needle) {
  if (!needle) return fail('Usage: node fleet.mjs get <nameOrPath>');
  const reg = loadRegistry();
  if (!reg.present) return fail(`No fleet registry at ${reg.file}.`);

  const byName = reg.entries.find(
    (e) => typeof e.name === 'string' && e.name.toLowerCase() === needle.toLowerCase()
  );
  const wanted = normPath(needle);
  const byPath = reg.entries.find((e) => {
    const raw = e.path ?? e.root ?? e.dir;
    return typeof raw === 'string' && normPath(raw) === wanted;
  });

  const entry = byName ?? byPath;
  if (!entry) return fail(`No fleet entry matching "${needle}" (tried name, then path).`);
  process.stdout.write(formatRegistry(entry));
}

function cmdNextPorts() {
  const reg = loadRegistry();
  if (!reg.present) {
    console.error(`No fleet registry at ${reg.file} — allocating from an empty fleet.`);
  }
  console.log(JSON.stringify(nextPorts(reg.entries), null, 2));
}

function cmdAdd(flags) {
  const name = flags.name;
  const rawPath = flags.path;
  const tier = flags.tier;

  if (!name || !rawPath || !tier) {
    return fail(
      'Usage: node fleet.mjs add --name <n> --path <p> --tier <full|light> [--ports auto|<devPort>]'
    );
  }
  if (!TIERS.includes(tier)) return fail(`--tier must be one of: ${TIERS.join(', ')}`);

  const reg = loadRegistry();
  if (reg.present && !reg.canonical) {
    return fail(
      `${reg.file} is not in the canonical { "projects": [...] } shape; convert it before adding.`
    );
  }

  const data = reg.present ? reg.raw : { portRuleNote: DEFAULT_PORT_RULE_NOTE, projects: [] };
  const entries = data.projects;

  if (entries.some((e) => String(e.name).toLowerCase() === name.toLowerCase())) {
    return fail(`A project named "${name}" is already on the fleet.`);
  }
  const resolved = path.resolve(rawPath);
  const dupe = entries.find((e) => {
    const raw = e.path ?? e.root ?? e.dir;
    return typeof raw === 'string' && normPath(raw) === normPath(resolved);
  });
  if (dupe) return fail(`Path ${resolved} is already on the fleet as "${dupe.name}".`);
  if (!fs.existsSync(resolved)) {
    console.error(`Warning: ${resolved} does not exist on disk yet — adding anyway.`);
  }

  let ports = null;
  if (flags.ports !== undefined) {
    const taken = takenBlocks(entries);
    if (flags.ports === 'auto') {
      ports = nextPorts(entries);
    } else if (/^\d+$/.test(String(flags.ports))) {
      const dev = Number(flags.ports);
      if (dev % BLOCK !== 0) return fail(`--ports must name a block boundary (e.g. 7000), got ${dev}.`);
      if (SKIPPED_BLOCKS.has(dev)) {
        return fail(`The ${dev} block is permanently skipped (X11 unsafe-port list).`);
      }
      if (taken.has(dev)) return fail(`Port block ${dev} is already taken by another project.`);
      ports = { dev, e2e: dev + 1 };
    } else {
      return fail('--ports takes "auto" or a dev port on a block boundary (e.g. 7000).');
    }
  }

  const entry = { name, path: resolved, tier };
  if (ports) entry.ports = { dev: ports.dev, e2e: [ports.e2e, ports.e2e] };
  entries.push(entry);

  fs.mkdirSync(path.dirname(reg.file), { recursive: true });
  fs.writeFileSync(reg.file, formatRegistry(data), 'utf8');
  process.stdout.write(formatRegistry(entry));
}

// ---------------------------------------------------------------------------
// entry point
// ---------------------------------------------------------------------------

const USAGE = `Usage:
  node fleet.mjs list
  node fleet.mjs get <nameOrPath>
  node fleet.mjs next-ports
  node fleet.mjs add --name <n> --path <p> --tier <full|light> [--ports auto|<devPort>]

Registry: ~/.claude/fleet.json (override with FLEET_JSON).
Exit: 0 success, 1 error.`;

function parseFlags(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq !== -1) flags[a.slice(2, eq)] = a.slice(eq + 1);
      else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) flags[a.slice(2)] = argv[++i];
      else flags[a.slice(2)] = true;
    } else {
      positional.push(a);
    }
  }
  return { flags, positional };
}

function main() {
  const argv = process.argv.slice(2);
  const command = argv[0];
  const { flags, positional } = parseFlags(argv.slice(1));

  if (!command || command === '-h' || command === '--help' || command === 'help') {
    console.log(USAGE);
    process.exit(command ? 0 : 1);
  }

  switch (command) {
    case 'list':
      return cmdList();
    case 'get':
      return cmdGet(positional[0]);
    case 'next-ports':
      return cmdNextPorts();
    case 'add':
      return cmdAdd(flags);
    default:
      return fail(`Unknown command "${command}".\n\n${USAGE}`);
  }
}

main();
