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

Features are built spec-first with [Spec Kit](https://github.com/github/spec-kit). The agent you are talking to
coordinates and talks to you; each role runs headless, with the agent, model and effort set in `.agents/agents.json`:

| Role      | Default agent | Claude Code      | Codex                 |
| --------- | ------------- | ---------------- | --------------------- |
| plan      | same          | `opus`, high     | `gpt-6.3-astra`, high |
| analyze   | other         | `opus`, high     | `gpt-6.3-astra`, high |
| tests     | other         | `sonnet`, medium | `gpt-6.2-sol`, medium |
| implement | same          | `sonnet`, medium | `gpt-6.2-sol`, medium |
| converge  | same          | `sonnet`, medium | `gpt-6.2-sol`, medium |
| review    | other         | `opus`, high     | `gpt-6.3-astra`, high |

"Same" is the tool you use and "other" the other one, so Claude Code and Codex check each other's work. Both need to be
installed and signed in (`node packages/workflow/src/cli.ts agents --me claude` shows it). To change a role on your machine only,
put the entries to override in `.agents/agents.local.json`, for example
`{"roles": {"tests": {"claude": {"model": "opus"}}}}`.

In Claude Code (in Codex, type `$spec` and `$build` instead):

1. `/spec <idea>` creates a worktree and a branch `<NNN>-<name>` for the feature, then writes `specs/<NNN>-<name>/`
   with Spec Kit: the spec (what and why), your answers to its questions, the plan (how, written by the plan role) and
   the tasks, which the analyze role checks against the rest. It stops for your approval after each one and commits it.
2. `/build <NNN>` continues in the same worktree. The tests role writes the acceptance tests and proves they fail; the
   implement role writes the code without changing those tests or how they run; `pnpm verify` runs; the converge role
   checks the code against the spec and the review role reviews it. It ends with a pull request holding both the spec
   and the code, which says which agent and model did what.
3. You review and merge.

The principles every feature is checked against are in `.specify/memory/constitution.md`; how to work in the repo is in
`AGENTS.md`. `/spec` doesn't push, and `/build` only builds features that `/spec` created and you approved on this
machine. The GitHub account's token needs read and write access to contents and
pull requests.

The Spec Kit commands (`/speckit-specify`, `/speckit-plan` and so on) can also be used on their own. They are in
`.agents/skills/speckit-*`, installed with Spec Kit's Claude Code integration; Codex reads the same files. The
`specify` CLI that installs and upgrades them is set up in the dev container, pinned in `.devcontainer/post-create.sh`.
To upgrade, on a branch with no uncommitted changes:

```sh
git log --oneline -- .specify ':!.specify/memory/constitution.md' '.agents/skills/speckit-*'   # only Spec Kit installs
uv tool install --force specify-cli==<version>   # and update SPECIFY_VERSION in post-create.sh
specify init --here --force --integration claude --script sh --non-interactive
git diff   # Spec Kit's files only; the constitution, specs/ and our skills should be untouched
```

`--force` overwrites Spec Kit's files without asking, so the first command checks that nobody changed them here.
`specify integration upgrade claude` alone refreshes only the skills, not the scripts and templates they use.

### The workflow script

`packages/workflow` does the bookkeeping, so that the skills only decide what to run and what to ask you
(`node packages/workflow/src/cli.ts --help` lists its commands):

- It runs one role at a time and compares the worktree before and after. The implementer can't change the acceptance
  tests or their setup, the reviewer can't change anything, and nobody can change what checks or steers the agents. Only
  the script commits.
- Rejecting a run never deletes work: whatever was there is saved under `refs/speckit/<NNN>-<name>/attempts/` first.
  `git show <ref>` shows it.
- `ready` refuses to publish unless this exact commit passed `pnpm verify` and was reviewed.
- It keeps its records, with every prompt, report and log, in `.git/speckit/<NNN>-<name>/`. They stay on this machine;
  `cleanup` deletes them with the worktree and the branch.

The roles run without a sandbox, because Codex's can't start in the dev container, and without GitHub credentials: the
script removes the token, the global git config (where VS Code's forwarded credential helper lives) and the SSH
agent. That keeps them from pushing by accident, but it isn't isolation: they can read every file the container user
can, including the main checkout. Real isolation would take a separate container.

Spec Kit's installed files are left out of `pnpm nx format:check`, because the upgrade compares them with the versions
it installed.

## Layout

```text
packages/        # libraries and apps (pnpm workspace packages); workflow/ is the script behind /spec and /build
tools/verify.sh  # what `pnpm verify` runs
specs/           # one folder per feature: spec, plan and tasks (Spec Kit)
.agents/         # skills, roles/ (instructions per role), agents.json (who runs each role)
.specify/        # Spec Kit: constitution, templates and scripts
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
