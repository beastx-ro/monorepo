# Implementation Plan: Canton Employer Pipeline

**Branch**: `001-canton-employer-pipeline` | **Date**: 2026-12-24 | **Spec**: [spec.md](./spec.md)

## Summary

A command line, `employer-directory`, in a new TypeScript package `packages/employer-directory`. `run <canton>` reads
every company of a canton from the commercial register's linked data (LINDAS, SPARQL), stores it in Postgres, and for
each company that isn't in liquidation checks candidate websites (Wikidata's official website for its UID, then
addresses guessed from its legal name) against the spec's verification rules. On a verified or group website it then
looks for the career page and recognises the recruitment platform. Runs can be interrupted and resumed, and repeated to
pick up register changes. `summary <canton>` prints the coverage.
Only free endpoints are used. Every external service sits behind an interface, so the tests use prepared registers and
an in-process fake web, never the internet.

Design documents: [research.md](./research.md) (decisions and what was checked live),
[data-model.md](./data-model.md) (tables and state rules), [contracts/cli.md](./contracts/cli.md) (commands and
output), [contracts/library.md](./contracts/library.md) (exported functions and types),
[quickstart.md](./quickstart.md) (how to check it).

## Decisions from the user's answers

| Topic             | Decision                                                                                                                                     |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Data store        | Postgres through `pg`; a Postgres 18 service is added to `.github/workflows/ci.yml` (approved; see below)                                    |
| Candidate sources | Wikidata P856 for the company's UID (P4829), and guesses from the legal name, in several spellings and shortened, on `.ch`, `.swiss`, `.com` |
| Structure         | one package, `packages/employer-directory`: pipeline code with the command line on top                                                       |
| Crawler identity  | `beastx-employer-directory/<version> (+https://github.com/beastx-ro/monorepo)`                                                               |
| Budget            | free endpoints only: LINDAS, Wikidata Query Service, company websites; no API keys, no paid services                                         |

## Technical Context

**Language/Version**: TypeScript ~6.0 on Node 26, which runs the `.ts` sources directly (type stripping), as
`packages/workflow` does. `erasableSyntaxOnly`, `verbatimModuleSyntax`, `.ts` import extensions.

**Primary Dependencies**: `pg` (Postgres), `cheerio` (HTML), `robots-parser` (robots.txt), `ipaddr.js` (address
ranges); `@types/pg` for development. HTTP with `node:http`/`node:https`.

**Storage**: Postgres 18 (dev container service; CI service). Database `EMPLOYER_DIRECTORY_DATABASE`, default
`employer_directory`. Schema in [data-model.md](./data-model.md), one SQL migration.

**Testing**: Vitest (`test` target, inferred by `@nx/vitest`) for acceptance and unit tests against Postgres;
Playwright's test runner without a browser (`e2e` target, inferred by `@nx/playwright/plugin`) for the command line as a
child process.

**Target Platform**: the dev container (Linux), run by the team from a terminal. No hosting.

**Project Type**: library with a command line (CLI).

**Performance Goals**: a canton of 7,000 companies within 24 hours unattended (SC-004). 8 companies are checked at a
time; a rough estimate for SH is 3.5 hours, more if many sites time out (research.md, "Fetching politely and safely").

**Constraints**: FR-010's politeness limits (one request per second per host, 10 pages per company, 10 s per page including redirects,
robots.txt); no request to private or local networks; no paid requests; no page contents or people's details stored.

**Scale/Scope**: one canton per run; SH 6,699 companies, ZH about 139,000 on 2026-12-24. 2 commands, 4 tables.

## Constitution Check

_GATE: checked before Phase 0 and again after Phase 1._

| Principle               | Status                        | How                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I. Specs are the source | Pass                          | Each command, outcome and rule traces to a story, requirement or edge case. The choices the spec leaves open are listed under "Assumed" below for the user to confirm; they add no feature.                                                                                                                                                              |
| II. Test-first          | Pass                          | Every acceptance scenario and edge case is mapped to a test below, written by the tests role before the code. What the user sees (command output) is covered in `e2e/`.                                                                                                                                                                                  |
| III. Checks don't move  | Pass, with an approved change | The only change to a protected file is the Postgres service in `.github/workflows/ci.yml`, approved by the user. The Playwright generator adds `**/test-output` to the ignores in the root `eslint.config.mjs`, also approved. No other shared lint, TypeScript or test settings change; the new project's own configs are created by the Nx generators. |
| IV. Safe in public      | Pass                          | Tests use substitutes for the register, Wikidata and websites. Fixtures use made-up companies. The crawler identity has no personal details. Results stay in the local database. CI's Postgres password is a throwaway value, like the dev container's.                                                                                                  |

Re-check after Phase 1: still passing. The design adds no project beyond the one the user chose and no dependency
beyond those above.

## Project Structure

### Documentation (this feature)

```text
specs/001-canton-employer-pipeline/
├── spec.md
├── plan.md              # this file
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── cli.md           # commands, options, output, exit codes
│   └── library.md       # exported functions and types
└── tasks.md             # written next, by /speckit-tasks
```

### Source Code

```text
packages/employer-directory/
├── package.json              # @beastx/employer-directory, "type": "module", bin employer-directory → src/bin.ts
├── tsconfig.json, tsconfig.lib.json, tsconfig.spec.json
├── vitest.config.mts
├── playwright.config.ts      # testDir e2e, no webServer, no browser project
├── eslint.config.mjs
├── src/
│   ├── bin.ts                # process entry: main(process.argv.slice(2), productionDependencies())
│   ├── index.ts              # the exports in contracts/library.md
│   ├── cli/                  # main(), argument parsing (node:util parseArgs), run/summary commands, progress
│   ├── cantons.ts
│   ├── sparql.ts             # SparqlTransport over HTTP
│   ├── register/lindas.ts    # RegisterSource for LINDAS, isInLiquidation
│   ├── wikidata/wikidata.ts  # WebsiteDirectory
│   ├── web/                  # Network (node:http/https), isPublicAddress, robots.txt, per-host rate limit, crawler, HTML parsing
│   ├── website/              # guessCandidates, candidatesFor, verification rules, excluded sites
│   ├── careers/              # career link keywords, platforms table, detectPlatform
│   ├── pipeline/             # import, due flags, the run loop with 8 workers, interruption, checkCompany
│   ├── store/                # openStore, migrations/0001_initial.sql, repositories, readCompanies/readSummary/readRuns
│   ├── report/               # formatSummary
│   ├── testing/              # test substitutes, written by the tests role (see Testing)
│   └── **/*.spec.ts          # unit and acceptance tests
└── e2e/
    ├── cli.spec.ts
    └── support/              # launch.ts, scenarios
```

**Structure Decision**: one package, as the user chose. Folders follow the pipeline's stages so each stage can be
tested on its own through the exports in `contracts/library.md`.

### Generating the project

The tests role creates the project, after checking `--help` for both generators:

```sh
unset NX_WORKSPACE_ROOT_PATH
pnpm nx g @nx/js:lib packages/employer-directory --name=employer-directory \
  --importPath=@beastx/employer-directory --bundler=tsc --unitTestRunner=vitest --linter=eslint \
  --testEnvironment=node --minimal
pnpm nx g @nx/playwright:configuration --project=employer-directory --directory=e2e --skipInstall
```

Then, in the new project only:

- delete the sample code and tests;
- `package.json`: `"type": "module"`, `"bin": { "employer-directory": "./src/bin.ts" }`, dependencies as above;
- `tsconfig.lib.json` and `tsconfig.spec.json`: the same compiler options as `packages/workflow` (`types: ["node"]`,
  `allowImportingTsExtensions`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `lib: ["es2023"]`, `importHelpers:
false`). `tsconfig.lib.json` excludes `src/testing/**`, and `tsconfig.spec.json` includes it;
- `vitest.config.mts`: `include` `src/**/*.spec.ts`, `testTimeout` 20 s (database setup);
- `playwright.config.ts`: `testDir: './e2e'`, no `webServer`, one project without a browser (`use: {}`), `timeout` 60 s.

`nx sync` then adds the project to the root `tsconfig.json` references; `pnpm verify` checks that with `sync:check`.

## Testing

### Substitutes (no internet, no cost)

Tests never use `productionDependencies()`. They call `main(argv, deps)` (vitest) or a launcher that does (e2e) with:

| Dependency           | Substitute                                                                                                                                                                                                                                                                                                             |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `register`           | `fakeRegister(companies)`: a prepared register; can be changed between runs, can throw `RegisterError` (`unreachable`, `incomplete`)                                                                                                                                                                                   |
| `websiteDirectory`   | `fakeWebsiteDirectory(map)`; can throw `WebsiteDirectoryError`                                                                                                                                                                                                                                                         |
| `network`            | `fakeWeb(sites)`: host name → addresses (none = no DNS); `(host, path)` → status, headers, body, or a redirect; `robots.txt`; delay, hang or `NetworkError`. Records every request with host, path, address, headers and time. Throws if asked for an unknown host, so a test fails rather than reaching the internet. |
| `limits`             | `DEFAULT_LIMITS` with `minIntervalMs: 20`, `pageTimeoutMs: 200`, so politeness and timeouts are measured in milliseconds                                                                                                                                                                                               |
| `progressIntervalMs` | `0`                                                                                                                                                                                                                                                                                                                    |
| `signal`             | an `AbortController` the test aborts, for example when the fake web sees the 3rd company's home page                                                                                                                                                                                                                   |
| `database`           | a fresh `employer_directory_test_<random>` database per test file, dropped in `afterAll`                                                                                                                                                                                                                               |
| `stdout`, `stderr`   | arrays collecting the text                                                                                                                                                                                                                                                                                             |

They live in `src/testing/` (`fake-register.ts`, `fake-web.ts`, `test-database.ts`) and are written by the tests role.
LINDAS and Wikidata parsing is unit-tested through `createLindasRegister({ transport })` and `createWikidataDirectory({
transport })` with response bodies shaped like the ones recorded in research.md, filled with made-up companies.
`createNodeNetwork()` is unit-tested against `http.createServer` on 127.0.0.1, called directly (its address isn't
checked by the network itself; `isPublicAddress` is a separate function with its own tests). No test touches a public
host.

### e2e

`e2e/cli.spec.ts` runs the command as a child process with Playwright's runner, with `PG*` from the environment and
its own database:

- `node src/bin.ts --help`, `node src/bin.ts run XY`, and `summary` on a database filled beforehand:
  the real entry point, which goes online only for `run`, so `run` is not called through it;
- `node e2e/support/launch.ts <args>` with `E2E_SCENARIO=<file>`: calls `main` with substitutes built from a scenario
  JSON (companies, Wikidata map, sites). Used for `run`, progress, Ctrl-C (SIGINT to the child) and resume.

### Scenario → test

Vitest tests are in `src/acceptance/`, named by scenario (`US1/AC2: …`). e2e tests are named the same way.

| Scenario                                                     | Test                                                                                                                                                |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| US1/AC1 all companies of the canton, once, with details      | `us1-websites.spec.ts`; e2e `run` then `summary` company count                                                                                      |
| US1/AC2 UID on home, legal notice or contact page            | `us1-websites.spec.ts` (one case per page)                                                                                                          |
| US1/AC3 name and postcode, no UID                            | `us1-websites.spec.ts`                                                                                                                              |
| US1/AC4 name and postcode, other UIDs → group website        | `us1-websites.spec.ts`                                                                                                                              |
| US1/AC5 neither → unverified, not presented                  | `us1-websites.spec.ts` (`readCompanies`: `website` null)                                                                                            |
| US1/AC6 no reachable candidate → not found                   | `us1-websites.spec.ts`                                                                                                                              |
| US1/AC7 liquidation → marked, no request                     | `us1-websites.spec.ts` (fake web records no request for it; all three spellings)                                                                    |
| US2/AC1 career link in de, fr, it, en                        | `us2-careers.spec.ts` (one case per language, page with no openings)                                                                                |
| US2/AC2 career link to another domain                        | `us2-careers.spec.ts`                                                                                                                               |
| US2/AC3 platform hosted, embedded or linked                  | `us2-careers.spec.ts` (three cases); `careers/platforms.spec.ts` (all 10 platforms)                                                                 |
| US2/AC4 no supported platform → not recognised               | `us2-careers.spec.ts`                                                                                                                               |
| US2/AC5 no career page → not found                           | `us2-careers.spec.ts`                                                                                                                               |
| US2/AC6 group website → career page looked for               | `us2-careers.spec.ts`                                                                                                                               |
| US2/AC7 neither verified nor group → not looked for          | `us2-careers.spec.ts` (no request after verification)                                                                                               |
| US3/AC1 summary                                              | `us3-results.spec.ts` (`readSummary`, `formatSummary`); e2e `summary` output                                                                        |
| US4/AC1 interrupt and resume                                 | `us4-resume.spec.ts` (abort signal; no completed check repeated); e2e SIGINT, exit 130, then resume                                                 |
| US4/AC2 new, changed, removed companies                      | `us4-resume.spec.ts` (`readAllCompanies`; removed left out of summary)                                                                              |
| US4/AC3 full recheck replaces results                        | `us4-resume.spec.ts` (`--recheck`; verified → not found replaces it)                                                                                |
| US4/AC4 name or postcode changed → checked again             | `us4-resume.spec.ts`                                                                                                                                |
| US4/AC5 failed recheck keeps result, next run retries        | `us4-resume.spec.ts` (timeout on recheck; then success on the next run; a failed career check alone is retried without verifying the website again) |
| Edge: unknown canton                                         | `edge-cases.spec.ts`; e2e `run XY` with the real entry                                                                                              |
| Edge: another run in progress, of the same or another canton | `us4-resume.spec.ts`; e2e second `run` refused                                                                                                      |
| Edge: register unreachable or incomplete                     | `edge-cases.spec.ts` (nobody marked no longer registered; exit 1)                                                                                   |
| Edge: timeout or error                                       | `edge-cases.spec.ts` (reason stored, next company checked, retried next run)                                                                        |
| Edge: robots.txt says stay away → not allowed                | `edge-cases.spec.ts` (no request beyond robots.txt)                                                                                                 |
| Edge: almost no content without scripts → needs a browser    | `edge-cases.spec.ts`                                                                                                                                |
| Edge: parked domain, directory, social network               | `edge-cases.spec.ts` (each kind, with the UID on the page, never verified)                                                                          |
| Edge: one website shared by a group                          | `edge-cases.spec.ts` (verified for one company, group for another)                                                                                  |
| Edge: private or local network, directly or by redirect      | `edge-cases.spec.ts` (no request to the address); `web/address-policy.spec.ts`                                                                      |

Requirements without a scenario of their own get tests in `src/acceptance/requirements.spec.ts`: FR-010 (User-Agent,
robots rules, one request per second per host across companies, at most 10 pages, timeout; `DEFAULT_LIMITS` equal the
spec's values), FR-014 (a marker phrase, an e-mail address and a
person's name on the fake pages appear in no database column) and FR-015 (progress lines during a run).

## Needs a human look

- **CI permissions (protected file)**: `.github/workflows/ci.yml` gets a Postgres service. The roles can't change
  `.github/`, so the coordinator applies this change and the pull request names it. Proposed change, on the `main`
  job:

  ```yaml
  services:
    postgres:
      image: postgres:18
      env:
        POSTGRES_PASSWORD: postgres
      ports:
        - 5432:5432
      options: >-
        --health-cmd pg_isready --health-interval 5s --health-timeout 5s --health-retries 10
  env:
    PGHOST: localhost
    PGUSER: postgres
    PGPASSWORD: postgres
  ```

- **Database migration**: `0001_initial.sql` creates the tables in data-model.md. Every command creates its database
  if missing and applies migrations automatically.
- **Personal data**: the register's legal names of sole proprietorships contain people's names, and they are stored in
  Postgres, in the team's environment. Nothing from websites about people is stored (FR-014).
- **Deleting data**: no company or result is ever deleted. A completed check replaces the company's previous result,
  and a website that is no longer verified or group loses its career page result. Tests drop only the
  `employer_directory_test_*` databases they created.
- **Visiting third-party websites**: the crawler visits company websites in bulk, identified with the repository's URL.
  It follows robots.txt and the spec's limits, and never visits private addresses.
- **Money**: none. LINDAS and Wikidata are free and need no account; no paid service is called.
- **Sign-in**: none.

## Assumed

Decisions the spec and the user's answers didn't settle. Each is described in research.md or data-model.md.

1. A redirect chain counts as one page; robots.txt doesn't count; the website search leaves at least 2 of the 10 pages
   for the career search.
2. Up to 30 guessed addresses: the full name with different words for "&" and both umlaut spellings, then the name without its place or last word (approved by the user; research.md has the order); HTTPS first, HTTP if HTTPS is refused.
3. "No UID at all" and "only other companies' UIDs" are judged over all checked pages of one candidate.
4. A candidate that failed for a temporary reason makes the website check "failed" unless another candidate is
   verified or a group website.
5. 401, 403 and 451 responses and `Crawl-delay` over 10 s count as "not allowed".
6. "Needs a browser": less than 200 characters of visible text, a `script` element, and no legal notice or contact link.
7. Parked domains, directories and social networks are dropped like unreachable candidates, so the result is "not
   found" if nothing else is found, with reason `excluded-site`.
8. A career link that robots.txt forbids is stored as "not allowed", with the platform recognised from its address.
9. Wikidata unreachable stops the run, like the register.
10. 8 companies at a time, fixed.
11. A company whose seat moved to another canton counts as "no longer registered" in the old one until the new canton
    is run.
12. Database name from `EMPLOYER_DIRECTORY_DATABASE`, default `employer_directory`; `PGDATABASE` is ignored.
