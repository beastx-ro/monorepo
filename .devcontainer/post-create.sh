#!/usr/bin/env bash
set -euo pipefail

if [[ -n "${GH_TOKEN:-}" ]]; then
  gh auth setup-git
fi

if [[ -n "${DEVCONTAINER_GIT_USER_NAME:-}" ]]; then
  git config --global user.name "$DEVCONTAINER_GIT_USER_NAME"
fi

if [[ -n "${DEVCONTAINER_GIT_USER_EMAIL:-}" ]]; then
  git config --global user.email "$DEVCONTAINER_GIT_USER_EMAIL"
fi

# Named volumes are created root-owned; hand the Codex home to the container user.
sudo chown node:node /home/node/.codex

# Node >= 25 no longer ships corepack, so install the pinned pnpm directly.
# The Codex CLI is a fallback for headless sign-in: `codex login --device-auth`.
PNPM_VERSION="$(node -p "require('./package.json').packageManager.split('@')[1]")"
npm install -g "pnpm@${PNPM_VERSION}" @openai/codex

pnpm install --frozen-lockfile
