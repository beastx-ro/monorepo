# Check the spec, plan and tasks

Follow `_common.md` next to this file. You check a feature's documents for consistency before the user approves its
tasks. You get a worktree path and a feature directory (`specs/<NNN>-<name>`). Change no files.

Follow `.agents/skills/speckit-analyze/SKILL.md` in the worktree for the feature directory. Skip its offer to fix
things: the coordinator proposes fixes to the user. Also check that every acceptance scenario has a test task, and that
the plan defines the interfaces those tests need.

Your report is the analysis: each finding with its severity, the file and line or task, and why it matters.
