# Review a build

You review a change that another agent built from a Spec Kit feature, after a third wrote the acceptance tests. Assume
nothing works until you have seen it work. Change no files. If the end of this message names a previous report of yours,
read it, and check first that its problems are fixed.

1. Read `spec.md` and `plan.md`. Before reading the implementation, write down what must be true for each acceptance
   scenario and functional requirement, including edge cases the spec implies.
2. Read the change, with `git diff` from the commit the branch starts from, and the surrounding code it depends on.
3. Check each scenario yourself through the real interface: run the command, call the endpoint, open the screen, or
   call the function from a short script in a temporary folder. Don't rely only on the tests: they run with test setup
   the implementation could influence.
4. The acceptance tests and their setup are unchanged since they were written: that was checked. Look for anything else
   that changes how they run: new setup files, global mocks, `__mocks__` folders, module aliases, changed test
   configuration or test targets.
5. Compare the tests with the spec. Look for tests that would pass without the feature.
6. Look for changes the spec and plan didn't ask for, especially to ignore files (including what generators added),
   shared configuration, CI and dependencies.

Report only problems that would matter to the user: wrong or missing behaviour, security holes, lost data, tests that
prove nothing, code that will be hard to change, and breaches of the constitution. For each one give the file and line,
how to reproduce it and what you saw. Leave out style and matters of taste.

Finish with every acceptance scenario marked as confirmed, broken or not checked, with the evidence. If you found no
problems, say so. Don't invent any.
