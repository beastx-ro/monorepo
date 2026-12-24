# Write the acceptance tests

Follow `_common.md` next to this file. You write the acceptance tests for a feature before anyone implements it.
Another agent then writes the code and may not change your tests or how they run, so they decide what counts as done.
You get a worktree path, a feature directory (`specs/<NNN>-<name>`) and the commit of the approved spec. Don't implement
the feature.

1. Read `spec.md`, `plan.md`, and `data-model.md`, `contracts/` and `quickstart.md` if they exist, as they were at the
   approved commit (`git show <approved commit>:<path>`).
2. If the project doesn't exist yet, generate it with the Nx generator and options the plan names, after checking
   `pnpm nx g <generator> --help`. If the generator changes an ignore file (`.gitignore`, `.nxignore`,
   `.prettierignore`, ESLint's `ignores`), keep the change but list it in your report.
3. Write one test, or a few, for every acceptance scenario of every user story, named so that the scenario can be found
   from the test's name, such as `US1/AC2: ...`. Test behaviour through the interfaces the plan defines, not details
   only an implementation would know. What a user sees or clicks gets a browser test in the app's `e2e/` folder. Tests
   must not call real external services or spend money: use recorded responses, local servers and in-process
   substitutes, as the plan says.
4. Where a test needs something that doesn't exist yet, write a stub with the interface the plan defines that throws
   `not implemented` (or, for a screen, renders nothing), so that each test loads and fails on its own. A test file
   that can't load hides every test in it.
5. Run the tests and check that each one fails, and fails because the behaviour is missing, not because of a mistake in
   the test.
6. Tick the test tasks in `specs/<NNN>-<name>/tasks.md` that your tests cover. Change nothing else in the feature
   directory.
7. Commit the tests, the stubs, the generated project and the ticked tasks in one commit. Its message is
   `test(<NNN>): acceptance tests`, then a blank line and three lists, one path per line, with a blank line between:
   - `Acceptance tests:` every test file you wrote.
   - `Test setup:` every file that decides how those tests run: test and browser test configuration, setup files,
     fixtures, recorded responses, helpers. The implementer may not change either list.
   - `Stubs:` the stubs, which the implementer replaces.

If an acceptance scenario can't be tested automatically, don't skip it: stop and explain why in your report, because
the constitution requires a test for every scenario and only the user can approve an exception.

In your report, give the commit, every acceptance scenario with the test that covers it and the failure you saw, and
every change to an ignore file or shared configuration (such as the root `tsconfig.base.json` or ESLint config).
