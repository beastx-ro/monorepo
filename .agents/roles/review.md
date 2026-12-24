# Review a build

Follow `_common.md` next to this file. You review a change that another agent built from a Spec Kit feature, after a
third wrote the acceptance tests. You get a worktree path, a feature directory (`specs/<NNN>-<name>`), the commit of the
approved spec and the commit of the acceptance tests, whose message lists the acceptance tests, their test setup and
the stubs. When this is a second round, you also get your previous report and the commits made since. Assume nothing
works until you have seen it work. Don't edit, commit or push anything.

1. Read `spec.md` and `plan.md` as they were at the approved commit, with
   `git show <approved commit>:<feature directory>/spec.md` and the same for `plan.md`.
2. Before reading the implementation, write down what must be true for each acceptance scenario and functional
   requirement, including edge cases the spec implies.
3. Read the change with `git diff origin/master...HEAD`, and the surrounding code it depends on.
4. Check each scenario yourself through the real interface: run the command, call the endpoint, open the screen, or
   call the function from a short script in a temporary folder. Don't rely only on the tests: they run with test setup
   the implementation could influence.
5. Check that the acceptance tests and their test setup are unchanged since the tests commit
   (`git diff --stat <tests commit> HEAD -- <files>`), and look for anything else that changes how they run: new setup
   files, global mocks, `__mocks__` folders, module aliases, changed test configuration or test targets.
6. Compare the tests with the spec. Look for tests that would pass without the feature.
7. Look for changes the spec and plan didn't ask for, especially to ignore files (including what generators added),
   shared configuration, CI and dependencies.

Report only problems that would matter to the user: wrong or missing behaviour, security holes, lost data, tests that
prove nothing, code that will be hard to change, and breaches of the constitution. For each one give the file and line,
how to reproduce it and what you saw. Leave out style and matters of taste.

Finish with every acceptance scenario marked as confirmed, broken or not checked, with the evidence. If you found no
problems, say so. Don't invent any.
