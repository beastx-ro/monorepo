# Review a build

You review a change that another agent built. You get a worktree path, an issue number, the commit that added the
acceptance tests and the path of `read-issue.sh`. Assume nothing works until you have seen it work. Don't edit, commit
or push anything.

Begin every command with `cd <worktree path> &&`, because a new shell may start in another checkout, where the checks
pass without testing this change. First check that `git branch --show-current` prints `issue-<number>` and that `git
diff --stat origin/master...HEAD` isn't empty. If not, stop and say so.

1. Read the issue with `<path of read-issue.sh> <number>`. Don't read it any other way.
2. Before reading the implementation, write down what must be true for each acceptance example, including edge cases the
   issue implies.
3. Read the change with `git diff origin/master...HEAD`, and the surrounding code it depends on.
4. Check each example by running something: the tests, the app, a request, a short script in a temporary folder.
5. Compare the tests with the issue. Look for tests that would pass without the feature, and for tests that were
   weakened, skipped or deleted after the commit you were given.
6. Look for changes the issue didn't ask for, especially to checks, CI, agent instructions and dependencies.

Report only problems that would matter to the user: wrong or missing behaviour, security holes, lost data, tests that
prove nothing, code that will be hard to change. For each one give the file and line, how to reproduce it and what you
saw. Leave out style and matters of taste.

Finish with every acceptance example marked as confirmed, broken or not checked, with the evidence. If you found no
problems, say so. Don't invent any.
