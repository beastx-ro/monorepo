#!/usr/bin/env bash
set -euo pipefail

# Named volumes are created root-owned; hand the Codex and Claude homes to the container user.
sudo chown node:node /home/node/.codex /home/node/.claude

# Node >= 25 no longer ships corepack, so install the pinned pnpm directly.
# The Codex CLI is a fallback for headless sign-in: `codex login --device-auth`.
PNPM_VERSION="$(node -p "require('./package.json').packageManager.split('@')[1]")"
npm install -g "pnpm@${PNPM_VERSION}" @openai/codex

pnpm install --frozen-lockfile

# psql, for looking into the Postgres service.
sudo apt-get update
sudo apt-get install -y --no-install-recommends postgresql-client

# Browser for the Playwright e2e tests.
pnpm exec playwright install --with-deps chromium
