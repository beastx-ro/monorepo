#!/usr/bin/env bash
set -euo pipefail

# Named volumes are created root-owned; hand the Codex and Claude homes to the container user.
sudo chown node:node /home/node/.codex /home/node/.claude

# Node >= 25 no longer ships corepack, so install the pinned pnpm directly.
# The Codex CLI is a fallback for headless sign-in: `codex login --device-auth`.
PNPM_VERSION="$(node -p "require('./package.json').packageManager.split('@')[1]")"
npm install -g "pnpm@${PNPM_VERSION}" @openai/codex

pnpm install --frozen-lockfile

# The Spec Kit CLI (`specify`), which installs and upgrades the speckit-* skills and .specify/ (see README). Its
# commands run without it. uv and specify go to ~/.local/bin, which is on the PATH.
UV_VERSION=0.14.0
SPECIFY_VERSION=1.5.1
curl -LsSf "https://astral.sh/uv/${UV_VERSION}/install.sh" | env UV_NO_MODIFY_PATH=1 sh
"$HOME/.local/bin/uv" tool install "specify-cli==${SPECIFY_VERSION}"

# psql, for looking into the Postgres service.
sudo apt-get update
sudo apt-get install -y --no-install-recommends postgresql-client

# Browser for the Playwright e2e tests.
pnpm exec playwright install --with-deps chromium
