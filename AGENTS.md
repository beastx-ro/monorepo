# Working in this repo

- This is an Nx monorepo using pnpm. Run tasks through Nx (`pnpm nx run`, `pnpm nx run-many`, `pnpm nx affected`)
  instead of calling the underlying tools directly.
- Always prefix Nx commands with `pnpm` so the workspace's Nx version is used, not a global one.
- Use Nx generators (`pnpm nx g ...`) to create projects instead of writing project scaffolding by hand.
- Don't guess CLI flags: check `--help` first.
- Postgres runs in the dev container, and the `PG*` environment variables point to it. It is shared by all worktrees, so
  use a separate database per app and worktree, and drop the ones you no longer need.
- In a worktree, start Nx commands (including `pnpm verify`) with `unset NX_WORKSPACE_ROOT_PATH &&`. The dev container's
  shells set it to the main checkout, and Nx then acts on that instead.
- Features are specified in `specs/<NNN>-<name>/` with Spec Kit (`/spec`, then `/build`) before they are built. The
  principles their specs, plans and code are checked against are in `.specify/memory/constitution.md`.
- `/spec` and `/build` keep track of a feature and run their roles (plan, analyze, tests, implement, converge, review)
  through the script in `packages/workflow`. Which agent, model and effort runs each role is set in
  `.agents/agents.json`, and on one machine in the git-ignored `.agents/agents.local.json`.

## Definition of done

- `pnpm verify` passes. It runs formatting, lint, typecheck, unit tests, build and browser tests, and CI runs the same
  command. Fix formatting with `pnpm nx format:write`.
- New behaviour has a test, and anything a user can see or click has one in the app's `e2e/` folder.
- Never get to green by skipping, deleting or loosening a check. If a check is wrong, say so and explain why.
