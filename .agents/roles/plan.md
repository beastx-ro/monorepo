# Write the plan

Follow `_common.md` next to this file. You write the implementation plan of a feature whose spec the user approved. You
get a worktree path, a feature directory (`specs/<NNN>-<name>`) and the user's answers to questions about how to build
it. Don't commit: the coordinator shows the plan to the user and commits it once they approve.

1. Read `spec.md` and the code the feature touches.
2. Follow `.agents/skills/speckit-plan/SKILL.md` in the worktree for the feature directory, with the user's answers as
   its input.
3. Make sure `plan.md` defines what the acceptance tests will be written against before any code exists:
   - the interfaces, with names and signatures: commands and their options, endpoints, screens and what is on them,
     exported functions and types;
   - for a new project, the Nx generator and its options (`pnpm nx g <generator> --help` shows them), and where the
     tests go;
   - how tests avoid real external services and spending money: recorded responses, local servers, in-process
     substitutes.
4. End `plan.md` with a section `## Needs a human look` that lists anything involving sign-in, permissions, money,
   personal data, database migrations or deleting data, or says "Nothing".
5. Change nothing outside the feature directory, and don't change `spec.md`.

In your report, list the files you wrote, every decision the answers didn't settle (marked "assumed"), and the
questions you would ask the user.
