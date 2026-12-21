---
name: spec
description: Turn a rough idea into an approved spec and open it as a GitHub issue that /build can implement.
argument-hint: <idea>
disable-model-invocation: true
---

# Spec

Turn the idea the user gave with this skill into a GitHub issue that an agent with no other context can build correctly.
If they gave none, ask for one. Don't write any code in this skill.

## 1. Understand

Look at the code the idea touches, if there is any. Then ask the user about whatever would change what gets built: who it
is for, what they can do when it works, what should happen when things go wrong, what to leave out. Ask a few questions
at a time and recommend an answer for each. Decide minor details yourself and list them in the spec. Stop asking once
you can write the acceptance examples without guessing.

## 2. Draft

Use this structure and keep it to about a page:

```markdown
## Outcome

Who can do what once this is done, and why it matters. Two or three sentences.

## Acceptance examples

1. Given <situation>, when <action>, then <result the user can observe>.

## Out of scope

- ...

## Design

The decisions a reviewer would otherwise argue about later: which project it lives in, data model, API, screens.
Include decisions you made on your own, marked "(assumed)".

## Needs a human look

Anything involving sign-in, permissions, money, personal data, database migrations or deleting data. Otherwise "Nothing".
```

- Each example must be checkable by an automated test. Cover the main path and the failures that matter.
- An issue should fit in one pull request that is comfortable to review. If the idea is bigger, propose splitting it into
  issues that each deliver something usable end to end, not layers such as "the database" and then "the UI".

## 3. Approve and open

Show the user the full title and text, and revise until they approve. The repository is public, so leave out secrets,
personal details and anything else that shouldn't be public, and point out what you left out.

Only after they approve, write the title and the text to temporary files and run:

```sh
gh issue create --title "$(cat <title file>)" --body-file <text file>
```

Finish with the issue link and the command that builds it: `/build <number>` in Claude Code, `$build <number>` in Codex. Don't start building.
