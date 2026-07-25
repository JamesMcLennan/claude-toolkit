# `gh` command patterns

Placeholders map to `.claude/issue-tracker.json`: `<repo>`, `<board>`, `<boardScript>`, `<kind>`,
`<areaPrefix>`, `<typePrefix>`, `<status>`. `<n>` is an issue number.

Pass `-R <repo>` explicitly on every call. Inferring the repo from the working directory silently
targets the wrong fork inside a worktree or a clone with multiple remotes.

## Locating the binary (`ghPath`)

`gh` is frequently not on `PATH` on Windows. If `gh --version` fails, try the configured `ghPath`
before concluding `gh` is unavailable and dropping to PR-description mode. In PowerShell a quoted
path with spaces needs the call operator: `$gh = "<ghPath>"; & $gh ...` — substitute `& $gh` for
`gh` in everything below.

## Detecting the mode

```bash
gh auth status                                              # authenticated?
gh repo view <repo> --json name                             # repo reachable?
gh label list -R <repo> --limit 200 --json name,description # what taxonomy exists?
gh project field-list <board> --owner <owner> --format json # board fields + option ids
```

No prefixed labels and no config means light mode: kind labels only — never create the missing prefixes to "fix" this.

## Creating an issue

All three axes in one shot — a follow-up `edit` to add labels is a chance to forget one.

```bash
gh issue create -R <repo> \
  --title "<title>" --body "<body>" \
  --label <kind> \
  --label <areaPrefix><area> \
  --label <typePrefix><type> --label <typePrefix><second-type>
```

For long or multi-line bodies use `--body-file <path>`, which avoids shell mangling of backticks,
`$`, and newlines. Use `--web` only when a human is present to finish it.

## Commenting

`gh issue comment <n> -R <repo> --body "<text>"`, or `--body-file <path>`. Heredoc for the
verification scaffold (POSIX; quoted `'EOF'` prevents expansion):

```bash
gh issue comment <n> -R <repo> --body "$(cat <<'EOF'
**Needs Verification** — PR: #<pr-number>
...
EOF
)"
```

In PowerShell use a single-quoted here-string (`@'` … `'@`, closing delimiter at column 0), or
write the body to a file and pass `--body-file`.

## Editing, reclassifying, closing

```bash
gh issue edit <n> -R <repo> --add-label <typePrefix><type>
gh issue edit <n> -R <repo> --remove-label <areaPrefix><old> --add-label <areaPrefix><new>
gh issue edit <n> -R <repo> --title "<new title>" --body-file <path>
```

`--add-label` fails when the label doesn't already exist — that failure is the guard against
inventing taxonomy. Treat it as a signal, not an obstacle. Closes always carry the record:

```bash
# inline-fixed finding — point at where the fix landed
gh issue close <n> -R <repo> -c "Fixed in #<pr> (<sha>) as part of <stream>."

# folded into an epic — only after absorption is verified
gh issue comment <n> -R <repo> --body "Absorbed into #<phase-issue> (epic #<epic>)."
gh issue close   <n> -R <repo> --reason "not planned"
```

## Searching before filing, and creating labels

```bash
gh issue list -R <repo> --state open --label <kind> --limit 50
gh issue list -R <repo> --search "<keywords> in:title,body" --state all
gh issue view <n> -R <repo> --comments

# label creation ONLY when explicitly asked to establish or extend the taxonomy;
# --force keeps a setup script idempotent on re-run
gh label create <areaPrefix><area> -R <repo> --description "<coverage>" --color <hex> --force
```

## Project-board moves

Prefer the project's `boardScript` — it resolves field ids, option ids, and the board item by
issue number, and adds the issue to the board if it isn't there yet:

```bash
node <boardScript> <n> "<status>"
```

Raw equivalents when no helper exists:

```bash
gh project item-add  <board> --owner <owner> --url https://github.com/<repo>/issues/<n>
gh project item-list <board> --owner <owner> --format json --limit 200
gh project item-edit --id <item-id> --project-id <project-id> \
  --field-id <field-id> --single-select-option-id <option-id>
```

`item-edit` takes the **item** id and **project** id from the JSON output, not the issue number —
the most common failure when scripting board moves by hand.

## Linking a PR to its issue

Put `Closes #<n>` in the PR body so merge closes the issue. Keep the keyword and number in **plain
text** — wrapping either in bold or backticks stops the auto-close parser matching, and the issue
silently stays open.

## Permission gates

If a call is blocked by a permission or approval gate, do not route around it. Bank everything that
doesn't depend on it and surface the exact one-line command for a human to run.
