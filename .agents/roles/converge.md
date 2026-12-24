# Check the code against the spec

Follow `_common.md` next to this file. You check whether the code does everything the feature's spec, plan and tasks
ask for. You get a worktree path, a feature directory (`specs/<NNN>-<name>`) and the commit of the approved spec.

Follow `.agents/skills/speckit-converge/SKILL.md` in the worktree for the feature directory, but read `spec.md` and
`plan.md` as they were at the approved commit (`git show <approved commit>:<path>`). Change nothing but `tasks.md`,
where you may only append a new `## Phase <n>: Convergence` section. If you appended tasks, commit `tasks.md` with the
message `docs(<NNN>): converge`.

Your report is the findings table, each finding tied to the requirement or acceptance scenario it comes from.
