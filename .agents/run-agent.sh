#!/usr/bin/env bash
# Runs one role of /spec or /build (plan, analyze, tests, implement, converge, review) headless, with the agent, model
# and effort that .agents/agents.json gives it, in a feature's worktree.
#
#   run-agent.sh --me claude|codex --check
#   run-agent.sh --me claude|codex --role <role> --worktree <path> --prompt <file> --report <file>
#
# --me is the tool the user is talking to. --check only checks that every role's agent is installed and signed in.
# A run fails (non-zero exit) if the agent fails, times out or writes no report, or if the worktree changes files that
# steer the agents, before or after the run.
#
# The agent runs without a sandbox (Codex's can't start in the dev container) and without GitHub credentials: no
# GH_TOKEN, no global or system git config (where VS Code's forwarded credential helper lives), no SSH agent. That keeps
# it from pushing by accident; it is not isolation, because it can still read every file the container user can.
set -euo pipefail

usage() {
  sed -n '5,6p' "$0" | sed 's/^# //' >&2
  exit 2
}

me='' role='' worktree='' prompt='' report='' check=false
while [ $# -gt 0 ]; do
  case "$1" in
    --me) me="${2:-}"; shift 2 ;;
    --role) role="${2:-}"; shift 2 ;;
    --worktree) worktree="${2:-}"; shift 2 ;;
    --prompt) prompt="${2:-}"; shift 2 ;;
    --report) report="${2:-}"; shift 2 ;;
    --check) check=true; shift ;;
    *) usage ;;
  esac
done
case "$me" in claude | codex) ;; *) usage ;; esac
command -v jq >/dev/null || { echo "run-agent.sh needs jq" >&2; exit 1; }

here="$(cd "$(dirname "$0")/.." && pwd -P)"
main="$(dirname "$(git -C "$here" rev-parse --path-format=absolute --git-common-dir)")"
config="$(jq . "$here/.agents/agents.json")"
if [ -f "$main/.agents/agents.local.json" ]; then
  config="$(jq -s '.[0] * .[1]' <(printf '%s' "$config") "$main/.agents/agents.local.json")"
fi

agent_for() { # role -> claude|codex
  local who
  who="$(jq -r --arg r "$1" '.roles[$r].who // empty' <<<"$config")"
  case "$who" in
    same) echo "$me" ;;
    other) if [ "$me" = claude ]; then echo codex; else echo claude; fi ;;
    *) echo "unknown role in .agents/agents.json: $1" >&2; return 1 ;;
  esac
}

signed_in() { # agent -> exit status
  case "$1" in
    codex) command -v codex >/dev/null && codex login status 2>&1 | grep -q 'Logged in' ;;
    claude) command -v claude >/dev/null && claude auth status 2>/dev/null | jq -e '.loggedIn == true' >/dev/null ;;
  esac
}

if $check; then
  failed=0
  for r in $(jq -r '.roles | keys[]' <<<"$config"); do
    a="$(agent_for "$r")"
    m="$(jq -r --arg r "$r" --arg a "$a" '.roles[$r][$a] | "\(.model), \(.effort) effort"' <<<"$config")"
    if signed_in "$a"; then echo "$r: $a ($m)"; else echo "$r: $a ($m) is not installed or not signed in"; failed=1; fi
  done
  exit "$failed"
fi

[ -n "$role" ] && [ -n "$worktree" ] && [ -n "$prompt" ] && [ -n "$report" ] || usage
[ -s "$prompt" ] || { echo "no prompt in $prompt" >&2; exit 2; }
worktree="$(cd "$worktree" && pwd -P)"
[ "$(git -C "$worktree" rev-parse --show-toplevel)" = "$worktree" ] || { echo "not a worktree: $worktree" >&2; exit 2; }

agent="$(agent_for "$role")"
model="$(jq -r --arg r "$role" --arg a "$agent" '.roles[$r][$a].model // empty' <<<"$config")"
effort="$(jq -r --arg r "$role" --arg a "$agent" '.roles[$r][$a].effort // empty' <<<"$config")"
minutes="$(jq -r --arg r "$role" '.roles[$r].timeout_minutes // 30' <<<"$config")"
[ -n "$model" ] && [ -n "$effort" ] || { echo "no model or effort for $role/$agent in .agents/agents.json" >&2; exit 1; }
signed_in "$agent" || { echo "$agent is not installed or not signed in; it runs the $role role" >&2; exit 1; }

steering=(tools/verify.sh .github .agents .claude .codex .specify AGENTS.md CLAUDE.md)
check_worktree() { # when
  local changed
  changed="$(
    git -C "$worktree" diff --name-only origin/master...HEAD -- "${steering[@]}"
    git -C "$worktree" status --porcelain -- "${steering[@]}"
  )"
  if [ -n "$changed" ]; then
    printf '%s: the worktree changes files that steer the agents:\n%s\n' "$1" "$changed" >&2
    return 1
  fi
  if [ -L "$worktree/.specify/feature.json" ]; then
    echo "$1: .specify/feature.json is a symbolic link" >&2
    return 1
  fi
}
check_worktree "before the $role run"

gh_config="$(mktemp -d)"
trap 'rm -rf "$gh_config"' EXIT
name="$(git -C "$worktree" config user.name || echo agent)"
email="$(git -C "$worktree" config user.email || echo agent@localhost)"
isolate=(
  env -u GH_TOKEN -u GITHUB_TOKEN -u GH_ENTERPRISE_TOKEN -u SSH_AUTH_SOCK -u GIT_ASKPASS -u SSH_ASKPASS
  -u VSCODE_GIT_ASKPASS_MAIN -u VSCODE_GIT_ASKPASS_NODE -u VSCODE_GIT_ASKPASS_EXTRA_ARGS -u VSCODE_GIT_IPC_HANDLE
  -u REMOTE_CONTAINERS_IPC -u REMOTE_CONTAINERS_SOCKETS
  -u NX_WORKSPACE_ROOT_PATH -u SPECIFY_INIT_DIR -u SPECIFY_FEATURE -u SPECIFY_FEATURE_DIRECTORY
  GH_CONFIG_DIR="$gh_config" GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_TERMINAL_PROMPT=0
  GIT_AUTHOR_NAME="$name" GIT_AUTHOR_EMAIL="$email" GIT_COMMITTER_NAME="$name" GIT_COMMITTER_EMAIL="$email"
)

before="$(git -C "$worktree" rev-parse HEAD)"
: >"$report"
echo "$role: $agent, $model, $effort effort, up to $minutes minutes" >&2
set +e
cd "$worktree"
case "$agent" in
  codex)
    timeout "${minutes}m" "${isolate[@]}" codex exec -m "$model" -c "model_reasoning_effort=$effort" \
      -s danger-full-access --ephemeral -C "$worktree" -o "$report" - <"$prompt" >"$report.log" 2>&1
    ;;
  claude)
    timeout "${minutes}m" "${isolate[@]}" claude -p --model "$model" --effort "$effort" \
      --permission-mode bypassPermissions --no-session-persistence <"$prompt" >"$report" 2>"$report.log"
    ;;
esac
status=$?
set -e

echo "commits made: $(git -C "$worktree" rev-list --count "$before..HEAD")" >&2
git -C "$worktree" log --oneline "$before..HEAD" >&2
git -C "$worktree" status --short >&2
if [ "$status" = 124 ]; then
  echo "$role: $agent timed out after $minutes minutes; its log is $report.log" >&2
  exit 1
elif [ "$status" != 0 ]; then
  echo "$role: $agent failed with exit status $status; its log is $report.log" >&2
  exit 1
elif [ ! -s "$report" ]; then
  echo "$role: $agent wrote no report; its log is $report.log" >&2
  exit 1
fi
check_worktree "after the $role run"
echo "$role: done; the report is $report" >&2
