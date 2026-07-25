#!/usr/bin/env node
/**
 * Frontmatter gate for every plugin component that Claude Code loads by metadata.
 *
 * Why this exists: a skill or agent whose YAML frontmatter fails to parse does NOT error at
 * load time — it loads with *empty metadata* and every field is silently dropped. The component
 * keeps existing on disk, passes JSON-manifest validation, and simply never appears in the skill
 * or agent listing. With no `description` there is nothing for the model to match against, so the
 * component can never auto-trigger; with no `disable-model-invocation` a deliberately manual skill
 * quietly becomes indistinguishable from a broken one.
 *
 * The bug class that motivated it (v0.2.3): a `: ` (colon-space) inside an unquoted YAML plain
 * scalar. It is illegal YAML but reads as perfectly ordinary English prose, so it survives review:
 *
 *     description: Run a disciplined refactor: characterisation-test gate, ...
 *     description: ... code that has not shipped yet: route those to review-diff.
 *     argument-hint: [project-name|--all] [--dry-run]     # two flow sequences, not a string
 *
 * Three components across both plugins were dead this way and nothing caught it — CI validated
 * the JSON manifests only. Prose punctuation is exactly the kind of edit that gets made without
 * thinking about YAML, so this check runs on every push.
 *
 * Local run:  npm install js-yaml --no-save && node scripts/validate-frontmatter.mjs
 */

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

let YAML
try {
  YAML = require('js-yaml')
} catch {
  console.error('js-yaml is not installed. Run: npm install js-yaml --no-save')
  process.exit(2)
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---/

/** Every component kind Claude Code reads frontmatter from, and the fields it must carry. */
const TARGETS = [
  { kind: 'skill', required: ['name', 'description'] },
  { kind: 'agent', required: ['name', 'description'] },
]

const ls = (dir) => (existsSync(dir) ? readdirSync(dir) : [])

/** Collect { kind, path } for every skill SKILL.md and agent .md across all plugins. */
function collect() {
  const found = []
  for (const plugin of ls('plugins')) {
    const root = join('plugins', plugin)
    if (!statSync(root).isDirectory()) continue

    // A plugin may expose a single SKILL.md at its root instead of a skills/ directory.
    const rootSkill = join(root, 'SKILL.md')
    if (existsSync(rootSkill)) found.push({ kind: 'skill', path: rootSkill })

    for (const name of ls(join(root, 'skills'))) {
      const p = join(root, 'skills', name, 'SKILL.md')
      if (existsSync(p)) found.push({ kind: 'skill', path: p })
    }

    // Underscore-prefixed files in agents/ load as real agents too — validate everything here.
    for (const name of ls(join(root, 'agents'))) {
      if (!name.endsWith('.md')) continue
      found.push({ kind: 'agent', path: join(root, 'agents', name) })
    }
  }
  return found
}

const errors = []

for (const { kind, path } of collect()) {
  const text = readFileSync(path, 'utf8')
  const match = text.match(FRONTMATTER)

  if (!match) {
    errors.push([path, 'no YAML frontmatter block — the file loads with empty metadata'])
    continue
  }

  let data
  try {
    data = YAML.load(match[1])
  } catch (e) {
    // The message carries the line:column of the offending token, which is what makes this
    // actionable — a colon-space is otherwise invisible in a 700-character description.
    errors.push([path, `frontmatter failed to parse (all fields silently dropped): ${e.message.split('\n')[0]}`])
    continue
  }

  if (!data || typeof data !== 'object') {
    errors.push([path, 'frontmatter is not a mapping'])
    continue
  }

  const { required } = TARGETS.find((t) => t.kind === kind)
  for (const field of required) {
    if (!data[field]) errors.push([path, `missing required field \`${field}\``])
  }

  // description + when_to_use are truncated together at 1,536 chars in the listing Claude matches
  // against, so anything beyond that is invisible for triggering purposes.
  const listing = `${data.description ?? ''}${data.when_to_use ?? ''}`
  if (listing.length > 1536) {
    errors.push([path, `description + when_to_use is ${listing.length} chars (listing truncates at 1536)`])
  }
}

if (errors.length) {
  for (const [path, message] of errors) {
    console.error(`::error file=${path}::${message}`)
    console.error(`  ✘ ${path}\n    ${message}`)
  }
  console.error(`\n${errors.length} frontmatter error(s).`)
  process.exit(1)
}

console.log('All skill and agent frontmatter parses, carries its required fields, and fits the listing budget.')
