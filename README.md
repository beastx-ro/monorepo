# beastx monorepo

[Nx](https://nx.dev) monorepo using pnpm workspaces and TypeScript project references.

## Getting started (dev container)

The dev environment is fully contained in Docker: no host folders are mounted. Source code, `node_modules`, the pnpm
store and Codex state all live in Docker volumes.

Prerequisites: Docker and VS Code with the **Dev Containers** extension. You don't need a local clone.

1. In VS Code run **Dev Containers: Clone Repository in Container Volume...** and enter
   `https://github.com/beastx-ro/monorepo`.
2. The container installs pnpm (version pinned in `package.json#packageManager`) and the Codex CLI, then runs
   `pnpm install`.
3. The Codex extension (`openai.chatgpt`) is installed automatically. Sign in once from the Codex panel; credentials are
   stored in the `beastx-monorepo-codex-home` volume and survive container rebuilds. If the browser sign-in can't reach
   the container (port 1455 busy on the host), run `codex login --device-auth` in the container terminal instead.

Notes:

- Don't use **Reopen in Container** on a local clone — that bind-mounts the folder from your machine.
- Your work exists only inside the source volume: commit and push regularly. Deleting the volume deletes unpushed work.
- VS Code still forwards your git credentials / SSH agent into the container so `git push` works; nothing is mounted.

## Layout

```text
packages/        # libraries and apps (pnpm workspace packages)
nx.json          # Nx config (plugins, inferred targets, defaultBase=master)
tsconfig.base.json
.devcontainer/   # dev container definition
```

## Common commands

```sh
# Generate a library
pnpm nx g @nx/js:lib packages/my-lib

# Run a target for one project / many / only what changed
pnpm nx build my-lib
pnpm nx run-many -t build typecheck
pnpm nx affected -t lint test build typecheck

# Explore the project graph
pnpm nx graph

# Format
pnpm nx format:write
```

Nx keeps TypeScript project references in sync automatically when running `build`/`typecheck`; run
`pnpm nx sync` to do it manually.

## CI

`.github/workflows/ci.yml` runs format check, `nx sync:check` and `nx affected` on pushes to `master` and on pull
requests.
