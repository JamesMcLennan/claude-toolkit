# The new-project interview

The judgment half of scaffolding. Ask these in order — each answer narrows the next, and asking them
out of order produces guesses. One question at a time; wait for the answer.

**Ground rule:** every answer below is *asked for*, not derived. Anything you fill in without asking
goes on the "derived" list in the closing read-back, where the user can catch it. A plausible default
silently accepted is the failure mode this interview exists to prevent.

In `--adopt` mode the scaffolder's report gives you a *starting proposal* for most of these. Present
it as a proposal — "your `package.json` has `test:unit` and `test:e2e`; which one blocks a PR?" —
never as a settled fact.

---

## Q1 — Stack

> What is this project, in one line, and what is it built on? Language, framework, datastore, auth,
> test runners. What is the remote?

**Why:** an agent that has to infer the stack from source code re-infers it every session, differently
each time, and expensively. This is the cheapest fact in the file and the most read.

**Feeds:** CLAUDE.md identity line, `**Stack:**`, `**Repo:** / **Local:**`, and the first rows of
`## Commands`.

---

## Q2 — Source layout

> Where does code live, and which directories are load-bearing? What is generated or vendored and
> should never be hand-edited?

**Why:** the section an agent reads to place a *new* file correctly. Trim it to what a newcomer needs
— a full tree is noise, and generated directories listed as if they were source invite edits that
get overwritten on the next build.

**Feeds:** CLAUDE.md `## Project Structure`. Generated/vendored paths are also candidates for a
`denyEdit` rule in Q4.

---

## Q3 — The canonical pattern

> Show me one route, handler, or entry point that new code should look like. What are its steps, in
> order? What must never be skipped?

**Why:** the highest-leverage question in the interview. "Auth → scope → validate → call a lib
function → respond" is worth more to an implementer than any amount of prose about architecture,
because it is copyable. Ask for a real file, not a description — then name that file so agents can
read it.

**Feeds:** CLAUDE.md `## Project Structure` (annotate the exemplar file) and the guidance a backend
implementer archetype gets. If the pattern has a step that is easy to skip and expensive to miss, it
is also a Q4 invariant.

---

## Q4 — What must never happen

> What has broken here before, or would be bad enough that you want it blocked rather than reviewed?

Ask these four sub-questions explicitly — each maps to a different guardrails mechanism, and users
volunteer the first while forgetting the rest:

| Ask | Feeds |
|---|---|
| **Protected files** — what must never be hand-edited? (generated clients, lockfiles, schema files, `.env*`) | `denyEdit` — add `allowPattern` for exceptions like `.env.example`, or a `sentinel` + `ttlMinutes` where edits are legitimate but must be deliberate |
| **Dangerous commands** — what should never be run against this repo? (destructive resets, force-push, prod-pointed migrations) | `denyBash` — the `reason` must say *what to do instead*, since it is what the model reads |
| **SDK-only-in-module seams** — is there a library that may be imported in exactly one place? (the DB client, the auth SDK, the mailer, the analytics client) | `seamGuards` — `contentPattern` + `allowedPaths`; these are content-inspecting, so they catch the import wherever it is written |
| **Secrets** — where do credentials live, and what must never reach a commit or a log? | `denyEdit` on the secret files, and a Core Invariant naming the seam |

**Why:** this is the section every agent archetype obeys, so it earns its place only if something
enforces it. Writing the enforcer attribution forces the question "what stops this?" at the moment
the rule is authored — and "nothing" is a useful answer to get early.

**Feeds:** CLAUDE.md `## Core Invariants` (five or six bullets, each ending `*(enforcer)*`) plus the
matching `denyEdit` / `denyBash` / `seamGuards` entries. Propose the enforcer as you go so the bullet
and the rule are written together, never one without the other.

---

## Q5 — Verification

> What commands prove a change is good? Which of them must pass before a PR, and in what order?

Then, separately:

> Is any of those suites expensive, slow, or metered — something you would not want run
> automatically?

**Why:** the Definition of Done is only real if the hooks run the same commands the doc names. And an
expensive suite that hooks fire automatically gets disabled by the first person who gets a surprise
bill, which quietly removes the gate entirely. Gating it explicitly keeps it real.

**Feeds:** CLAUDE.md `## Definition of Done` and `## Commands`; `verify.typecheck`, `verify.test`,
`verify.reviewerAgent` in guardrails — mirrored **verbatim**. A metered suite becomes
`verify.e2e: { command, auto: false, reason: "<their words>" }`; the `reason` is shown to agents, so
record why, not just that.

Also settle `lint.default` here (the per-file command, using `{file}`) and `sourceGlobs` — which
changed files should trigger the verification gate at all.

---

## Q6 — Deliberate deviations

> Where should this project *not* work like your others? Anything you have already decided to do
> differently, and do not want corrected?

**Why:** the single most valuable question when adopting an existing repo. Fleet norms are defaults,
not laws — a project that genuinely should use migrations, or genuinely has no test suite, is not
drifting, it is different. Unrecorded, that difference gets "fixed" by the next audit and re-argued
every few months.

**Feeds:** `notes.inversions` — one plain line per deviation, in the user's own framing, e.g.
*"Migrations are the correct schema workflow here — this project ships to customers."* Also worth a
sentence in CLAUDE.md `## Guardrails & Hooks`.

---

## Q7 — Issue tracking

> Do issues for this project go somewhere? Which repo, which board, and is there a labelling scheme
> to follow?

**Why:** without this, work that should be tracked either vanishes or lands in whatever repo the CLI
defaults to from the current directory. "No tracker" is a perfectly good answer — record it so
nothing tries to file.

**Feeds:** `.claude/issue-tracker.json` — `{ repo: "owner/name", board: <number>, projectId?: "..." }`
— which `scripts/board-status.mjs` reads. Cache `projectId` there after the first resolve. Note the
label taxonomy in CLAUDE.md `## Docs & Issues`. If there is no tracker, write no config file.

---

## Q8 — Ports

> The fleet allocated dev `<x000>` and e2e `<x001>`. Confirm — and tell me if anything already on
> this machine holds those.

**Why:** allocation is only real once it is wired into the scripts. An unpinned dev server takes
whatever is free and collides with whichever project started first, producing failures that look
like application bugs. (Historically the 6000 block is unusable — browsers refuse it.)

**Feeds:** `package.json` `dev`/`start` → `--port <dev>`; any Playwright config `webServer.command`,
`webServer.url`, and `use.baseURL` → the e2e port. The `port-wiring` check verifies exactly this.
`light`-tier projects get no allocation — confirm that is right rather than assuming it.

---

## Close — read back two lists

Before declaring done, show the user **two separate lists**:

**Confirmed** — everything they told you, in their words: stack, layout, the canonical pattern, each
never-happen rule and its enforcer, the verification commands and which are gated, each deviation,
the tracker, the ports.

**Derived** — everything you filled in that they did *not* say: enforcers you proposed, sections you
deleted as not-applicable, `sourceGlobs`, lint commands inferred from the toolchain, anything carried
over from the adopt report without an explicit yes.

Keeping them apart is the whole point. A merged list reads as agreement and gets skimmed; a "derived"
list invites the correction that is cheap now and expensive in six months, when an agent is following
the guess confidently and nobody remembers it was one.
