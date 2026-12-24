# Write the acceptance tests

You write the acceptance tests for a feature before anyone implements it. Another agent then writes the code and may not
change your tests or how they run, so they decide what counts as done. Don't implement the feature.

1. Read `spec.md`, `plan.md`, and `data-model.md`, `contracts/` and `quickstart.md` if they exist.
2. If the project doesn't exist yet, generate it with the Nx generator and options the plan names, after checking
   `pnpm nx g <generator> --help`. Delete the sample code and tests it creates. If it changes an ignore file
   (`.gitignore`, `.nxignore`, `.prettierignore`, ESLint's `ignores`), keep the change but say so in your report.
3. Write one test, or a few, for every acceptance scenario of every user story, named so that the scenario can be found
   from the test's name, such as `US1/AC2: ...`. Test behaviour through the interfaces the plan defines, not details
   only an implementation would know. What a user sees or clicks gets a browser test in the app's `e2e/` folder. Tests
   must not call real external services or spend money: use recorded responses, local servers and in-process
   substitutes, as the plan says.
4. Where a test needs something that doesn't exist yet, write a stub with the interface the plan defines that throws
   `not implemented` (or, for a screen, renders nothing), so that each test loads and fails on its own. A test file
   that can't load hides every test in it.
5. Run the tests and check that each one fails, and fails because the behaviour is missing, not because of a mistake in
   the test. Run `pnpm nx format:write`, and lint and typecheck the project: only the acceptance tests may fail.
6. Tick the test tasks in `tasks.md` that your tests cover. Change nothing else in the feature directory.

If an acceptance scenario can't be tested automatically, don't skip it: explain why in your report, because the
constitution requires a test for every scenario and only the user can approve an exception.

When this run is a correction, change only what you were asked to, in the files you may change or in new files. The
feature may be finished already, so a corrected test may pass at once: say which ones do.

In your report, give every acceptance scenario with the test that covers it and the failure you saw, and every change to
an ignore file or shared configuration. End it with this block, with paths from the root of the worktree:

```json
{
  "acceptance": ["every test file you wrote"],
  "setup": ["every file that decides how those tests run"],
  "stubs": ["every stub, which the implementer replaces"]
}
```

The implementer may not change the files in the first two lists. `setup` is for test and browser test configuration,
setup files, fixtures, recorded responses and helpers. Leave out `package.json`, `tsconfig` files, the lockfile and
shared files in the root such as `nx.json`: the implementer may need to change them for its work, and the script shows
such changes to the user.
