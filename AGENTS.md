# Working in this repo

- This is an Nx monorepo using pnpm. Run tasks through Nx (`pnpm nx run`, `pnpm nx run-many`, `pnpm nx affected`)
  instead of calling the underlying tools directly.
- Always prefix Nx commands with `pnpm` so the workspace's Nx version is used, not a global one.
- Use Nx generators (`pnpm nx g ...`) to create projects instead of writing project scaffolding by hand.
- Don't guess CLI flags: check `--help` first.
