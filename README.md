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

### GitHub account and git identity

The container can use a dedicated GitHub account, independent of what your host git is signed in to. Export these on
the host (e.g. in `~/.zshrc`) and restart VS Code so it picks them up:

```sh
export BEASTX_GH_TOKEN=github_pat_...            # fine-grained PAT, scoped to beastx-ro repos
export BEASTX_GIT_USER_NAME="Your Name"
export BEASTX_GIT_USER_EMAIL="you@example.com"
```

Inside the container the token is `GH_TOKEN` (used by `gh`), and git uses it for `https://github.com` through
`gh auth git-credential`. Name and email become the global git identity. Unset variables are ignored and the defaults
apply. They're applied on every container start (`.devcontainer/post-start.sh`), so after changing them run
**Dev Containers: Rebuild Container** (or restart it) for `remoteEnv` to refresh.

Any process in the container (including Codex) can read the token, so keep its scope minimal.

### Services

The dev container runs with Docker Compose (`.devcontainer/docker-compose.yml`). VS Code attaches to the `workspace` service;
add supporting services (databases, queues, ...) to the same file. They share a network, so code in `workspace` reaches a
service by its name (e.g. `postgres:5432`). Run **Dev Containers: Rebuild Container** after changing the file.

Postgres 18 is included. `PGHOST`, `PGUSER` and `PGPASSWORD` are set in `workspace`, so `psql` connects without options.
Its data is in the `beastx-monorepo-postgres-data` volume and survives rebuilds. No port is published to the host.

Notes:

- Don't use **Reopen in Container** on a local clone — that bind-mounts the folder from your machine.
- Your work exists only inside the source volume: commit and push regularly. Deleting the volume deletes unpushed work.
- Without `BEASTX_GH_TOKEN`, VS Code forwards your host git credentials into the container instead; nothing is mounted
  either way.

## Building with agents

In Claude Code (in Codex, type `$spec` and `$build` instead). The skills are in `.agents/skills`, and `.claude/skills` links
there:

1. `/spec <idea>` asks about the idea, writes a spec with acceptance examples and, once you approve it, opens it as a
   GitHub issue.
2. `/build <issue number>` implements the issue in its own worktree: failing tests first, then the code, `pnpm verify`, a
   review by a separate agent and a pull request.
3. You review and merge.

`/build` works from `origin/master`, and only reads issues and comments posted by the GitHub account the container is
signed in to. Anyone with write access to the repository can still edit those. The account's token needs
read and write access to contents, issues and pull requests.

## Layout

```text
packages/        # libraries and apps (pnpm workspace packages)
tools/verify.sh  # what `pnpm verify` runs
nx.json          # Nx config (plugins, inferred targets, defaultBase=master)
tsconfig.base.json
.devcontainer/   # dev container definition (Docker Compose)
```

## Common commands

```sh
# Check everything: formatting, lint, types, tests, build, browser tests
pnpm verify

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

`.github/workflows/ci.yml` runs `pnpm verify` on pushes to `master` and on pull requests, limited to the projects affected
by the change.
