# beastx monorepo Constitution

## Core Principles

### I. Specs Are the Source of Intent

Every feature starts as a folder in `specs/<NNN>-<name>/` with `spec.md` (what and why), `plan.md` (how) and `tasks.md`
(the steps), each approved by a human before the next one is written. Code MUST NOT add behaviour that the spec doesn't
ask for; when the work shows that the spec is wrong or incomplete, the spec is changed first and the change is
approved. Rationale: the spec is what a reviewer checks the code against, so it has to say what was actually built.

### II. Test-First (NON-NEGOTIABLE)

Every acceptance scenario in the spec becomes an automated test before the code that makes it pass, and each test MUST
fail first because the behaviour is missing. Anything a user can see or click MUST have a test in the app's `e2e/`
folder. After the tests are committed, a test MAY change only when it contradicts the spec, and the change MUST be
explained in the pull request. Rationale: a test written after the code tends to check what the code does, not what
the spec asks for.

### III. `pnpm verify` Defines Done

A change is done only when `pnpm verify` passes: formatting, lint, typecheck, unit tests, build and browser tests, the
same command CI runs. Nobody gets to green by skipping, deleting or loosening a check, including ignore files, lint
rules and test configuration. If a check is wrong, say so and explain why instead. Rationale: agents can't be trusted
to judge their own work, so the checks must not move.

### IV. Workspace Conventions

The repository is an Nx monorepo using pnpm. Tasks MUST run through Nx and be prefixed with `pnpm` (`pnpm nx run`,
`pnpm nx run-many`, `pnpm nx affected`), projects MUST be created with Nx generators (`pnpm nx g ...`), and CLI flags
are checked with `--help`, never guessed. Rationale: the same commands work for every project, in every worktree and
in CI.

### V. Safe by Default

The repository is public: specs, code, tests and output committed to it MUST NOT contain secrets, credentials or
personal details. Tests MUST NOT call real external services or spend money; they use recorded responses, local
servers and in-process substitutes. The Postgres service in the dev container is shared by all worktrees, so each app
and worktree uses its own database and drops it when no longer needed. Rationale: anything committed is published,
and parallel agents must not interfere with each other.

## Human Review Points

A human approves, in this order: the spec, the plan, the tasks and the pull request. Anything involving sign-in,
permissions, money, personal data, database migrations or deleting data is listed in the plan and in the pull request
for a human to look at. Agents never merge pull requests.

## Agent Workflow

`/spec <idea>` (`$spec` in Codex) creates the feature's worktree and branch `<NNN>-<name>`, and writes and commits the
spec, plan and tasks with Spec Kit, stopping for approval after each. `/build <NNN>` (`$build`) continues in the same
worktree: it implements the tasks test-first, runs `pnpm verify`, has a separate agent with a fresh context check the
code against the spec and review it, and opens the pull request. Agents ask before changing what checks or steers them
(`tools/verify.sh`, `.github/`, `.agents/`, `.claude/`, `.codex/`, `.specify/`, `AGENTS.md`, shared lint or TypeScript
settings) unless the spec asks for it.

## Governance

This constitution and `AGENTS.md` (the runtime guidance agents read in every session) MUST agree; a change to one
updates the other in the same pull request. Amendments are made with `/speckit-constitution`, reviewed in a pull
request and versioned semantically: MAJOR for removing or redefining a principle, MINOR for adding a principle or
section or materially expanding one, PATCH for clarifications. The plan's constitution check and the review in
`/build` verify compliance; a deviation MUST be justified in the plan and approved by a human.

**Version**: 1.0.0 | **Ratified**: 2026-12-24 | **Last Amended**: 2026-12-24
