#!/usr/bin/env bash
# Prints an issue for /build. The repository is public, so only text written by the signed-in GitHub account is printed:
# anything else could be an attempt to give the agent instructions.
set -euo pipefail

number="${1:-}"
if [[ ! "$number" =~ ^[0-9]+$ ]]; then
  echo "usage: read-issue.sh <issue number>" >&2
  exit 2
fi

me="$(gh api user --jq .login)"
issue="$(gh issue view "$number" --json number,title,body,state,author,comments)"

author="$(jq -r .author.login <<<"$issue")"
if [[ "$author" != "$me" ]]; then
  echo "Issue #$number was opened by $author, not $me. Its text is not shown." >&2
  exit 1
fi

jq -r --arg me "$me" '
  ([.comments[] | select(.author.login == $me)]) as $mine
  | "# #\(.number) \(.title) [\(.state)]\n\n\(.body)",
    ($mine[] | "\n## Comment, \(.createdAt)\n\n\(.body)"),
    ((.comments | length) - ($mine | length) | select(. > 0) | "\n(\(.) comments by other people not shown)")
' <<<"$issue"
