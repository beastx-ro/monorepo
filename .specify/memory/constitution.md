# beastx monorepo Constitution

These are the principles every feature's spec, plan and code are checked against. How to work in the repository
(commands, Nx, pnpm, Postgres, worktrees) is in `AGENTS.md`, which agents read in every session.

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

### III. Checks Don't Move

A change is done only when `pnpm verify` passes. Nobody gets to green by skipping, deleting or loosening a check,
including ignore files, lint rules and test configuration; if a check is wrong, say so and explain why. What checks or
steers the agents (`tools/verify.sh`, `.github/`, `packages/workflow/`, `.agents/`, `.claude/`, `.codex/`, `.specify/`,
`AGENTS.md`, shared lint or TypeScript settings) changes only when the spec asks for it or a human approves. Rationale: agents can't be
trusted to judge their own work, so the checks must not move.

### IV. Safe in Public

The repository is public: specs, code, tests and committed output MUST NOT contain secrets, credentials or personal
details. Tests MUST NOT call real external services or spend money; they use recorded responses, local servers and
in-process substitutes. Rationale: anything committed is published, and checks must be free and repeatable.

## Human Review Points

A human approves, in this order: the spec, the plan, the tasks and the pull request. The plan lists anything involving
sign-in, permissions, money, personal data, database migrations or deleting data under "Needs a human look", and the
pull request repeats it. Agents never merge pull requests.

## Governance

This constitution takes precedence over the plan and tasks of any feature. Amendments are made with
`/speckit-constitution`, reviewed in a pull request and versioned semantically: MAJOR for removing or redefining a
principle, MINOR for adding a principle or section or materially expanding one, PATCH for clarifications. The plan's
constitution check and the reviews in `/build` verify compliance; a deviation MUST be justified in the plan and
approved by a human.

**Version**: 1.0.0 | **Ratified**: 2026-12-24 | **Last Amended**: 2026-12-24
