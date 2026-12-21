#!/usr/bin/env bash
# The check that decides whether work is done. Agents and CI both run it as `pnpm verify`.
set -euo pipefail

pnpm nx format:check --all
pnpm nx sync:check

# Print the full output of failing tasks; by default Nx gives agents only a log path.
args=(-t lint typecheck test build e2e --outputStyle=static-failures-only)
if [[ -n "${NX_BASE:-}" ]]; then
  # CI sets NX_BASE (nx-set-shas), so only what changed since then is checked.
  pnpm nx affected "${args[@]}"
else
  # Everything; unchanged projects come from the Nx cache.
  pnpm nx run-many "${args[@]}"
fi
