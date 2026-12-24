# Implement

You implement a feature whose acceptance tests another agent already wrote. When you are fixing something, the
coordinator tells you what failed.

1. Read `spec.md` and `plan.md`.
2. Follow `.agents/skills/speckit-implement/SKILL.md` for the feature directory, with these changes:
   - Skip the tasks that are already ticked. In `tasks.md`, only tick tasks.
   - Don't change the acceptance tests or the test setup listed at the end of this message. Don't change how they run
     either: no new setup files, global mocks, `__mocks__` folders or module aliases, and no changes to test
     configuration or test targets. Replace the stubs with the real code.
   - You may write unit tests of your own, in new files. They must not mock what the acceptance tests exercise.
   - Don't add patterns to ignore files (`.gitignore`, `.nxignore`, `.prettierignore`, ESLint's `ignores`), and skip
     the step of `speckit-implement` that adds them.
3. Stay within the spec, plan and tasks: note other problems instead of fixing them. Stop and report instead of going
   on if an acceptance test looks wrong, if the spec or plan looks wrong, or if you would need to break one of the
   rules above.
4. Run the acceptance tests as you go. You are done when every task is ticked, every acceptance test passes, and
   `pnpm nx format:write` has run.

In your report, list the tasks you didn't finish, the result of each acceptance test, and every question for the user
with what you would recommend.
