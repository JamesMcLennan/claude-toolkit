#!/usr/bin/env node
//
// board-status.mjs — move a GitHub issue to a Status column on the project's board.
//
// Usage:
//   node board-status.mjs <issue-number> "<Status name>"
//   e.g. node board-status.mjs 119 "In Progress"
//
// Reads its coordinates from `.claude/issue-tracker.json` in the current working directory:
//
//   {
//     "repo":      "owner/name",       // required
//     "board":     4,                  // required — the project NUMBER shown in the board URL
//     "projectId": "PVT_...",          // optional — resolved and reported when absent
//     "ghPath":    "C:\\...\\gh.exe"   // optional — explicit gh binary
//   }
//
// A project with no such config has no board, and the script says so and stops.
//
// The Status field id, the matching option id, and the issue's board item id are all resolved by
// NAME at runtime, so the script survives board edits (renamed columns, reordered options, a
// rebuilt board). If the issue is not on the board yet it is added first, and the new item id is
// read straight out of `item-add` — re-listing is eventually consistent and often does not show a
// freshly added item.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const CONFIG_PATH = path.join(process.cwd(), '.claude', 'issue-tracker.json');
const WINDOWS_GH = 'C:\\Program Files\\GitHub CLI\\gh.exe';

function fail(msg) {
  console.error(`board-status: ${msg}`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// config
// ---------------------------------------------------------------------------

if (!fs.existsSync(CONFIG_PATH)) {
  fail('this project has no .claude/issue-tracker.json — no issue board is configured for it.');
}

let config;
try {
  config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
} catch (err) {
  fail(`.claude/issue-tracker.json does not parse: ${err.message}`);
}

const repo = typeof config.repo === 'string' ? config.repo.trim() : '';
const repoParts = repo.split('/').filter(Boolean);
if (repoParts.length !== 2) {
  fail('.claude/issue-tracker.json needs "repo": "owner/name".');
}
const [OWNER, REPO] = repoParts;

const board = config.board ?? config.project ?? null;
if (board === null || board === '' || !Number.isInteger(Number(board))) {
  fail('.claude/issue-tracker.json needs "board": <project number> (the number in the board URL).');
}
const PROJECT_NUMBER = String(Number(board));

// ---------------------------------------------------------------------------
// arguments — validated before the environment, so a usage error never depends on gh
// ---------------------------------------------------------------------------

const [, , issueArg, ...statusParts] = process.argv;
const issueNumber = Number(issueArg);
const statusName = statusParts.join(' ').trim();

if (!Number.isInteger(issueNumber) || !statusName) {
  fail('usage: node board-status.mjs <issue-number> "<Status name>"');
}

// ---------------------------------------------------------------------------
// gh binary: GH env override → config.ghPath → PATH → the standard Windows install
// ---------------------------------------------------------------------------

function onPath(bin) {
  const finder = process.platform === 'win32' ? 'where' : 'which';
  try {
    return spawnSync(finder, [bin], { encoding: 'utf8', windowsHide: true, timeout: 5000 }).status === 0;
  } catch {
    return false;
  }
}

function resolveGh() {
  if (process.env.GH) return process.env.GH;
  if (typeof config.ghPath === 'string' && config.ghPath.trim()) {
    const p = config.ghPath.trim();
    if (!fs.existsSync(p)) fail(`ghPath in .claude/issue-tracker.json points at "${p}", which does not exist.`);
    return p;
  }
  if (onPath('gh')) return 'gh';
  if (fs.existsSync(WINDOWS_GH)) return WINDOWS_GH;
  return null;
}

const GH = resolveGh();
if (!GH) {
  fail(
    'the GitHub CLI (gh) was not found — not on PATH, no "ghPath" in .claude/issue-tracker.json, ' +
      `and nothing at "${WINDOWS_GH}". Install gh, or set "ghPath" in the config (or the GH env var).`,
  );
}

function gh(args) {
  return execFileSync(GH, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}
function ghJson(args) {
  return JSON.parse(gh(args));
}

// ---------------------------------------------------------------------------
// 1. Resolve the Status field + the requested option (by name, case-insensitive).
// ---------------------------------------------------------------------------

const { fields } = ghJson(['project', 'field-list', PROJECT_NUMBER, '--owner', OWNER, '--format', 'json']);
const statusField = fields.find((f) => f.name === 'Status');
if (!statusField) fail(`could not find a 'Status' field on board #${PROJECT_NUMBER} (${OWNER}).`);

const wanted = statusName.toLowerCase();
const option = (statusField.options || []).find((o) => o.name.toLowerCase() === wanted);
if (!option) {
  const valid = (statusField.options || []).map((o) => `"${o.name}"`).join(', ');
  fail(`unknown status "${statusName}". Valid options: ${valid}`);
}

// ---------------------------------------------------------------------------
// 2. Resolve the project's node id (item-edit needs the id, not the number).
// ---------------------------------------------------------------------------

let projectId = typeof config.projectId === 'string' && config.projectId.trim() ? config.projectId.trim() : null;
if (!projectId) {
  const view = ghJson(['project', 'view', PROJECT_NUMBER, '--owner', OWNER, '--format', 'json']);
  projectId = view?.id ?? null;
  if (!projectId) fail(`could not resolve the node id of board #${PROJECT_NUMBER} (${OWNER}).`);
  console.error(
    `board-status: resolved projectId "${projectId}" — cache it as "projectId" in ` +
      '.claude/issue-tracker.json to skip this lookup next time.',
  );
}

// ---------------------------------------------------------------------------
// 3. Resolve the board item for this issue (adding it to the board if it isn't there yet).
// ---------------------------------------------------------------------------

function findItemId() {
  const { items } = ghJson([
    'project', 'item-list', PROJECT_NUMBER, '--owner', OWNER, '--format', 'json', '--limit', '300',
  ]);
  const item = items.find((i) => i.content && i.content.number === issueNumber);
  return item ? item.id : null;
}

let itemId = findItemId();
if (!itemId) {
  const { url } = ghJson(['issue', 'view', String(issueNumber), '-R', `${OWNER}/${REPO}`, '--json', 'url']);
  // Read the new item id straight from item-add — re-listing is eventually consistent and may not
  // show the freshly added item yet.
  const added = ghJson(['project', 'item-add', PROJECT_NUMBER, '--owner', OWNER, '--url', url, '--format', 'json']);
  itemId = added.id;
  if (!itemId) fail(`added #${issueNumber} to the board but could not resolve its item id.`);
}

// ---------------------------------------------------------------------------
// 4. Set the Status field value.
// ---------------------------------------------------------------------------

gh([
  'project', 'item-edit',
  '--id', itemId,
  '--field-id', statusField.id,
  '--project-id', projectId,
  '--single-select-option-id', option.id,
]);

console.log(`#${issueNumber} → ${option.name}`);
