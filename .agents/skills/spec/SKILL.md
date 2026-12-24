---
name: spec
description: Turn an idea into an approved Spec Kit spec, plan and tasks on a feature branch and worktree of its own, ready for /build.
argument-hint: <idea>
disable-model-invocation: true
---

# Spec

Turn the idea the user gave with this skill into `specs/<NNN>-<name>/` with an approved `spec.md`, `plan.md` and
`tasks.md`, committed on a branch and worktree of its own, so that `/build <NNN>` (`$build <NNN>` in Codex) can implement
it without any other context. If they gave no idea, ask for one. Don't write application code in this skill.

The steps below run Spec Kit's commands, which are the `speckit-*` skills next to this one. To run one, read its
`SKILL.md` in the worktree and follow it, with the input given here. Where it tells you to ask the user or wait for an
answer, do so.

## 1. Understand

Look at the code the idea touches, if there is any. If the idea is too vague to describe who it is for and what they can
do when it works, ask about that first, a few questions at a time, with a recommended answer for each. Leave the rest
to the clarify step.

A feature should fit in one pull request that is comfortable to review. If the idea is bigger, propose splitting it
into features that each deliver something usable end to end, not layers such as "the database" and then "the UI", and
specify one at a time.

## 2. Create the worktree

If the user gave the number of a feature that already has a branch `<NNN>-<name>` on this machine, continue it instead:
create its worktree if it has none (`git worktree add .claude/worktrees/<NNN>-<name> <NNN>-<name>`), check that
`git status` is clean there, and go on from the first step below whose result isn't committed yet. Otherwise:

Start in the main checkout and pick the next free number. Count every place a number can be taken, so that two `/spec`
runs at the same time don't pick the same one:

```sh
cd "$(git rev-parse --show-toplevel)" && git fetch origin
{ git ls-tree --name-only origin/master specs/ 2>/dev/null | sed 's|^specs/||'
  git for-each-ref --format='%(refname:lstrip=-1)' refs/heads refs/remotes/origin
  ls .claude/worktrees 2>/dev/null; } | grep -oE '^[0-9]{3}' | sort -n | tail -1
```

The number is one more than the highest printed, or `001` if none, padded to three digits. Choose a name of two to four
words in kebab case, such as `employer-career-pilot`. Then:

```sh
git worktree add --no-track .claude/worktrees/<NNN>-<name> -b <NNN>-<name> origin/master
cd .claude/worktrees/<NNN>-<name> && pnpm install --frozen-lockfile
```

Do all the work there. A new shell may start in the main checkout again, and the dev container's shells set
`NX_WORKSPACE_ROOT_PATH` to the main checkout, which makes Nx act on it. So begin every command with
`cd <absolute worktree path> && unset NX_WORKSPACE_ROOT_PATH &&`.

The feature directory is `specs/<NNN>-<name>`. Give it to every Spec Kit command as `SPECIFY_FEATURE_DIRECTORY`, so it
doesn't pick a directory of its own.

## 3. Specify

Run `speckit-specify` with the idea and what you learned in step 1 as the feature description. Show the user the spec,
including the questions it leaves open, and revise it until they approve it.

Then format and commit only the feature directory. `--files` takes a list of files and silently skips a directory:

```sh
files="$(git ls-files -co --exclude-standard specs/<NNN>-<name> | paste -sd, -)" &&
  pnpm nx format:write --files="$files" && git add specs/<NNN>-<name> && git commit -m "docs(<NNN>): spec"
```

## 4. Clarify

Run `speckit-clarify`. It asks up to five questions and writes the answers into the spec. Recommend an answer for each
question. If it finds nothing worth asking, say so and go on. Show the user what changed, then format and commit as in
step 3, with the message `docs(<NNN>): clarify spec`.

## 5. Plan

Ask the user about anything that would change how it gets built and that the code and the constitution don't already
decide, such as which project it lives in, data stores, external services and limits on cost. Recommend an answer for
each. Then run `speckit-plan` with those answers as input.

Add a section `## Needs a human look` at the end of `plan.md` that lists anything involving sign-in, permissions, money,
personal data, database migrations or deleting data, or says "Nothing".

Show the user the plan: the technical context, the constitution check, the project structure, the data model and
anything under "Needs a human look". Revise until they approve it, then format and commit as in step 3, with the message
`docs(<NNN>): plan`.

## 6. Tasks

Run `speckit-tasks`, then `speckit-analyze`. Fix every critical and high finding of the analysis in `tasks.md`. If a
fix needs a change to the spec or the plan, ask the user first. Show the user the number of tasks per user story, the
tasks that can run in parallel and any findings you didn't fix, then format and commit as in step 3, with the message
`docs(<NNN>): tasks`.

## 7. Finish

The repository is public, so before finishing, check that the feature directory holds no secrets, personal details or
anything else that shouldn't be public. Point out what you left out.

Don't push: `/build` pushes the branch with the code. Finish with the feature directory, the branch, the worktree path
and the command that builds it: `/build <NNN>` in Claude Code, `$build <NNN>` in Codex. Don't start building.
