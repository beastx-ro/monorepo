#!/usr/bin/env python3
"""Check that a feature's tasks.md changed only in the ways /build allows since a commit.

    check-tasks.py <worktree> <commit> <path of tasks.md, relative to the worktree>

Allowed: ticking a task ("- [ ]" to "- [x]") and appending tasks at the end under a new "## Phase <n>: Convergence"
heading. Anything else (a changed, removed, reordered or unticked line, or tasks appended without that heading) is
printed and makes the exit status 1.
"""

import re
import subprocess
import sys

TICK = re.compile(r"^(\s*- )\[ \]( .*)$")
CONVERGENCE = re.compile(r"^## Phase \d+: Convergence\b")


def main() -> int:
    if len(sys.argv) != 4:
        print(__doc__.strip().splitlines()[2].strip(), file=sys.stderr)
        return 2
    worktree, commit, path = sys.argv[1:]
    old = subprocess.run(
        ["git", "-C", worktree, "show", f"{commit}:{path}"], check=True, capture_output=True, text=True
    ).stdout.splitlines()
    with open(f"{worktree}/{path}", encoding="utf-8") as f:
        new = f.read().splitlines()

    problems = []
    for number, before in enumerate(old, start=1):
        if number > len(new):
            problems.append(f"line {number} was removed: {before}")
            continue
        after = new[number - 1]
        ticked = TICK.match(before)
        if after != before and not (ticked and after in (f"{ticked[1]}[x]{ticked[2]}", f"{ticked[1]}[X]{ticked[2]}")):
            problems.append(f"line {number} changed:\n  - {before}\n  + {after}")

    appended = [line for line in new[len(old) :] if line.strip()]
    if appended and not CONVERGENCE.match(appended[0]):
        problems.append(f"lines appended without a '## Phase <n>: Convergence' heading, starting: {appended[0]}")

    for problem in problems:
        print(problem)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
