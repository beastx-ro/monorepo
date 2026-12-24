# Implement

Follow `_common.md` next to this file. You implement a feature whose acceptance tests another agent already wrote. You
get a worktree path, a feature directory (`specs/<NNN>-<name>`), the commit of the approved spec and the commit of the
acceptance tests. When you are fixing something, you also get what failed.

1. Read `spec.md` and `plan.md` as they were at the approved commit (`git show <approved commit>:<path>`), and the
   message of the tests commit (`git log -1 --format=%B <tests commit>`). It lists the acceptance tests, their test
   setup and the stubs.
2. Follow `.agents/skills/speckit-implement/SKILL.md` in the worktree for the feature directory, with these changes:
   - Skip the test tasks that are already ticked.
   - Don't change the files listed under `Acceptance tests:` or `Test setup:`. Don't change how they run either: no new
     setup files, global mocks, `__mocks__` folders or module aliases, and no changes to test configuration or to the
     test targets of `project.json` or `package.json`. Replace the files listed under `Stubs:` with the real code.
   - You may write unit tests of your own, in new files. They must not mock what the acceptance tests exercise.
   - Don't add patterns to ignore files (`.gitignore`, `.nxignore`, `.prettierignore`, ESLint's `ignores`), and skip
     the step of `speckit-implement` that adds them.
   - Commit after each phase of `tasks.md`, with the tasks it ticked in the message. In `tasks.md`, only tick tasks.
3. Stay within the spec, plan and tasks: note other problems instead of fixing them. Stop and report instead of going
   on if an acceptance test looks wrong, if the spec or plan looks wrong, or if you would need to break one of the
   rules above.
4. Run the acceptance tests as you go. You are done when every task is ticked and every acceptance test passes.

In your report, list your commits, the tasks you didn't finish, the result of each acceptance test, and every question
for the user with what you would recommend.
