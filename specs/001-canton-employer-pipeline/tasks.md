# Tasks: Canton Employer Pipeline

**Input**: Design documents from `/specs/001-canton-employer-pipeline/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/cli.md, contracts/library.md, quickstart.md

**Tests**: Required (constitution principle II). The test tasks of every story are written, and fail, before any implementation task.

**Organization**: Tasks are grouped by user story. Paths are relative to `packages/employer-directory/` unless they start with `specs/` or `.github/`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: The user story the task belongs to
- **Who**: `/build`'s tests role does the tasks marked "(tests role)", the coordinator the one marked "(coordinator)", and the implement role all others

## Phase 1: Setup

**Purpose**: The project exists, and tests can run locally and in CI

- [x] T001 (tests role) Generate the project with the two Nx generators in plan.md "Generating the project", delete the sample code, and set up `package.json`, `tsconfig.lib.json`, `tsconfig.spec.json`, `vitest.config.mts` and `playwright.config.ts` as described there
- [x] T002 (tests role) Add the dependencies `pg`, `cheerio`, `robots-parser` and `ipaddr.js` and the development dependency `@types/pg` to `package.json`, and update the lockfile
- [x] T003 (coordinator) Add the Postgres 18 service and the `PG*` variables to `.github/workflows/ci.yml` exactly as in plan.md "Needs a human look"

---

## Phase 2: Foundational

**Purpose**: What every story's tests and code need

**⚠️ CRITICAL**: No story can be implemented before this phase is complete

### Test support and tests

- [x] T004 (tests role) Export every function, class, type and constant in contracts/library.md from `src/index.ts`, with stubs that throw `not implemented`, and add `src/bin.ts`
- [x] T005 [P] (tests role) Write `fakeRegister` and `fakeWebsiteDirectory` in `src/testing/fake-register.ts`
- [x] T006 [P] (tests role) Write `fakeWeb`, which records requests and throws on unknown hosts, in `src/testing/fake-web.ts`
- [x] T007 [P] (tests role) Write the helper that creates and drops a database per test file in `src/testing/test-database.ts`
- [x] T008 (tests role) Write the e2e launcher and its scenario files in `e2e/support/launch.ts` and `e2e/support/scenarios/`
- [x] T009 [P] (tests role) Test `parseCanton` and `CANTONS`, and the unknown canton and usage errors (edge case, exit code 2, no request made, no database created) and `--help`, in `src/acceptance/edge-cases.spec.ts` and `e2e/cli.spec.ts`
- [x] T010 [P] (tests role) Test `isPublicAddress` in `src/web/address-policy.spec.ts`, and `createNodeNetwork` against a server on 127.0.0.1 in `src/web/node-network.spec.ts`
- [x] T011 (tests role) Test politeness (FR-010) through `main`: User-Agent, robots.txt rules, one request per second per host across companies, at most 10 pages per company, a page timeout that covers a whole redirect chain, robots.txt answering 401, 403, 404, 429 and 503 or refusing connections, and the values of `DEFAULT_LIMITS`, in `src/acceptance/requirements.spec.ts`
- [x] T012 (tests role) Test that a private or local address is never contacted, directly or through a redirect (edge case), in `src/acceptance/edge-cases.spec.ts`

### Implementation

- [x] T013 [P] Implement the cantons in `src/cantons.ts`
- [x] T014 Write `src/store/migrations/0001_initial.sql` with the tables, enumerations, constraints and indexes in data-model.md. Each of these fields is defined in data-model.md: `companies.register_id`, `companies.uid`, `companies.legal_name`, `companies.legal_form_code`, `companies.legal_form_name`, `companies.street`, `companies.postcode`, `companies.locality`, `companies.municipality_id`, `companies.municipality_name`, `companies.canton`, `companies.purpose`, `companies.in_liquidation`, `companies.registered`, `companies.first_imported_at`, `companies.last_imported_at`, `companies.website_due`, `companies.career_due`, `website_results.register_id`, `website_results.outcome`, `website_results.address`, `website_results.candidate_source`, `website_results.evidence_page`, `website_results.evidence_rule`, `website_results.reason`, `website_results.checked_at`, `website_results.failed_at`, `website_results.failed_reason`, `career_results.register_id`, `career_results.outcome`, `career_results.address`, `career_results.platform`, `career_results.reason`, `career_results.checked_at`, `career_results.failed_at`, `career_results.failed_reason`, `runs.id`, `runs.canton`, `runs.full_recheck`, `runs.status`, `runs.started_at`, `runs.ended_at`, `runs.register_imported_at`, `runs.companies_to_check`, `runs.companies_done`, `runs.companies_failed`, `runs.reason`, `schema_migrations.version`, `schema_migrations.applied_at`
- [x] T015 Implement `openStore` (create the database if missing, apply migrations under a lock, `EMPLOYER_DIRECTORY_DATABASE`) in `src/store/store.ts` (depends on T014)
- [x] T016 [P] Implement `isPublicAddress` in `src/web/address-policy.ts` and `createNodeNetwork` in `src/web/node-network.ts`
- [x] T017 [P] Implement visible text, links, iframe and script sources, base address and charset in `src/web/html.ts`
- [x] T018 Implement `createCrawler` in `src/web/crawler.ts` and `src/web/robots.ts`: address check on every hop, robots.txt cache, per-host rate limit, redirects, timeouts, page budget, clean stored addresses, failure reasons and the "needs a browser" and "not allowed" rules in research.md (depends on T016, T017)
- [x] T019 Implement `main`, argument parsing and usage before the database is opened, exit codes and `productionDependencies` in `src/cli/main.ts` and `src/cli/dependencies.ts` (depends on T013, T015)

**Checkpoint**: The command starts, creates its database and rejects unknown cantons

---

## Phase 3: User Story 1 - Find the verified websites of a canton's companies (Priority: P1) 🎯 MVP

**Goal**: `run <canton>` imports every company and stores a verified, group, unverified or missing website for each

**Independent Test**: Run a canton with a prepared register and prepared websites, and compare the stored companies and websites

### Tests for User Story 1

- [x] T020 [P] [US1] (tests role) Test US1/AC1 to US1/AC7 in `src/acceptance/us1-websites.spec.ts`, with one case per page for AC2 and per spelling for AC7
- [x] T021 [P] [US1] (tests role) Test `createLindasRegister` (paging, grouping, canton fallback, count check, errors) in `src/register/lindas.spec.ts` and `createWikidataDirectory` in `src/wikidata/wikidata.spec.ts`, with prepared responses about made-up companies that use the variable names in research.md "Query results"; and `httpSparqlTransport` (POST, headers, timeout, retries, cancellation, HTTP errors) in `src/sparql.spec.ts` against a server on 127.0.0.1
- [x] T022 [P] [US1] (tests role) Test `guessCandidates` (the four examples in research.md "Guessing websites from the legal name", each word for "&", both umlaut spellings, names without their place or last word, order, duplicates and the limit of 30), `candidatesFor` and `isInLiquidation` in `src/website/candidates.spec.ts` and `src/register/liquidation.spec.ts`
- [x] T023 [US1] (tests role) Test the edge cases register unreachable or incomplete, Wikidata unreachable, website timeout or error, not allowed, needs a browser, parked domain, directory or social network, and a website shared by a group in `src/acceptance/edge-cases.spec.ts`
- [x] T024 [US1] (tests role) Test the progress lines (FR-015) and that no page content, e-mail address or person's name from a website reaches any database column, including from addresses with a login or an email address in them (FR-014), in `src/acceptance/requirements.spec.ts`
- [x] T025 [US1] (tests role) Test `run` as a child process, with its progress output, and stopped by an unreachable register, an incomplete register list and unreachable Wikidata (exit code 1), in `e2e/cli.spec.ts`

### Implementation for User Story 1

- [x] T026 [P] [US1] Implement `httpSparqlTransport` in `src/sparql.ts`
- [x] T027 [US1] Implement `createLindasRegister` and `isInLiquidation` in `src/register/lindas.ts` (depends on T026)
- [x] T028 [US1] Implement `createWikidataDirectory` in `src/wikidata/wikidata.ts` (depends on T026)
- [x] T029 [P] [US1] Implement `guessCandidates`, following research.md "Guessing websites from the legal name", and `candidatesFor` in `src/website/candidates.ts` and the excluded sites in `src/website/excluded-sites.ts`
- [x] T030 [US1] Implement the verification rules (FR-005) and how candidates combine into one result in `src/website/verify.ts` (depends on T018, T029)
- [x] T031 [US1] Implement the import of a new canton in one transaction, setting `companies.in_liquidation`, `companies.registered` and `companies.website_due` as defined in data-model.md, in `src/store/companies.ts` and `src/pipeline/import.ts` (depends on T015)
- [x] T032 [US1] Implement storing website results in `src/store/results.ts`, following data-model.md for `website_results.outcome`, `website_results.candidate_source`, `website_results.evidence_rule` and `website_results.failed_reason` (depends on T015)
- [x] T033 [US1] Implement `checkCompany` for the website part, with `onWebsite`, in `src/pipeline/check-company.ts` (depends on T030)
- [x] T034 [US1] Implement the run loop with 8 companies at a time, the `runs` record (`runs.status` as defined in data-model.md), the lock per canton, storing the website result from `onWebsite`, and progress in `src/pipeline/run.ts` and `src/store/runs.ts` (depends on T031, T032, T033)
- [x] T035 [US1] Implement the `run` command and its messages in `src/cli/run.ts` (depends on T034)
- [x] T036 [US1] Implement `readCompanies`, `readAllCompanies` and `readRuns` in `src/store/read.ts`

**Checkpoint**: A canton can be imported and its websites found

---

## Phase 4: User Story 2 - Find career pages and recruitment platforms (Priority: P2)

**Goal**: Each verified or group website gets a career page result and a platform

**Independent Test**: Run companies whose prepared websites have different kinds of career pages

### Tests for User Story 2

- [x] T037 [P] [US2] (tests role) Test US2/AC1 to US2/AC7 in `src/acceptance/us2-careers.spec.ts`, with one case per language for AC1 and per kind for AC3, and a website with several career links for the ranking
- [x] T038 [P] [US2] (tests role) Test `detectPlatform` for all 10 platforms, and a page with none, in `src/careers/platforms.spec.ts`
- [x] T039 [US2] (tests role) Test a career link that robots.txt forbids, a career page that needs a browser and one that times out in `src/acceptance/edge-cases.spec.ts`

### Implementation for User Story 2

- [x] T040 [P] [US2] Implement `PLATFORM_NAMES` and `detectPlatform` in `src/careers/platforms.ts`
- [x] T041 [P] [US2] Implement the career link keywords and their ranking in `src/careers/career-links.ts`
- [x] T042 [US2] Implement `checkCareerPage` in `src/careers/check-career-page.ts` and call the career search from `checkCompany` in `src/pipeline/check-company.ts` (depends on T040, T041)
- [x] T043 [US2] Store career results in `src/store/results.ts` and `src/pipeline/run.ts`, following data-model.md for `career_results.outcome`, `career_results.platform`, `career_results.failed_reason` and `companies.career_due` (depends on T042)

**Checkpoint**: Employers have career pages and platforms

---

## Phase 5: User Story 3 - See the coverage (Priority: P3)

**Goal**: `summary <canton>` shows how much of the canton was covered

**Independent Test**: Compare the summary with prepared stored results

### Tests for User Story 3

- [x] T044 [P] [US3] (tests role) Test US3/AC1 with `readSummary` and `formatSummary` in `src/acceptance/us3-results.spec.ts`: every count and share, companies in liquidation left out of every other count even with earlier results, failures by reason, the source (FR-013), and a canton that was never run
- [x] T045 [US3] (tests role) Test the `summary` output and its exit codes as a child process in `e2e/cli.spec.ts`

### Implementation for User Story 3

- [x] T046 [US3] Implement `readSummary` in `src/store/summary.ts`
- [x] T047 [US3] Implement `formatSummary` in `src/report/summary.ts` and the `summary` command in `src/cli/summary.ts` (depends on T046)

**Checkpoint**: The team can read the coverage of a canton

---

## Phase 6: User Story 4 - Stop, resume and refresh (Priority: P4)

**Goal**: Runs can be interrupted, resumed, refreshed and fully rechecked without losing good results

**Independent Test**: Interrupt and resume a run, then change the prepared register and run again

### Tests for User Story 4

- [x] T048 [P] [US4] (tests role) Test US4/AC1 to US4/AC5 in `src/acceptance/us4-resume.spec.ts`, including that a failed career check is retried without verifying the website again, and that a run interrupted during a career search keeps the website result
- [x] T049 [US4] (tests role) Test that a second run of the same canton is refused, and that a run left behind by a dead process is marked `interrupted`, in `src/acceptance/us4-resume.spec.ts`
- [x] T050 [US4] (tests role) Test Ctrl-C (exit code 130) followed by a resumed run, `--recheck`, and a refused second run of the same canton (exit code 1), as child processes in `e2e/cli.spec.ts`

### Implementation for User Story 4

- [x] T051 [US4] Implement updates, removals, returns and `--recheck` with the due rules in data-model.md "Import" in `src/pipeline/import.ts` and `src/store/companies.ts`
- [x] T052 [US4] Keep completed results when a later check fails, setting `website_results.failed_at` and `career_results.failed_at` as defined in data-model.md, in `src/store/results.ts`
- [x] T053 [US4] Implement interruption, resuming from the due flags, `checkCareerPage` for companies with only `companies.career_due`, and marking abandoned runs in `src/pipeline/run.ts` and `src/store/runs.ts` (depends on T051, T052)

**Checkpoint**: All stories work

---

## Phase 7: Polish

- [x] T054 [P] Describe the package, its commands and its database in `README.md`, and add the package to the layout in the repository's own `README.md` (at the repository root)
- [x] T055 Run the automated checks in `specs/001-canton-employer-pipeline/quickstart.md` section 1, including `pnpm verify`, and check that no test database is left behind

## Phase 8: One run at a time

The review found that runs of two cantons can visit a shared website faster than FR-010 allows. The user decided that only one run may be in progress.

- [x] T056 (tests role) Change the tests of the refused second run to the new rule and message in contracts/cli.md, and test that a run of another canton is refused too and that a run left behind by another canton is marked `interrupted`, in `src/acceptance/us4-resume.spec.ts` and `e2e/cli.spec.ts`
- [x] T057 Use one lock for all cantons in `src/store/store.ts` and `src/pipeline/run.ts`, mark abandoned runs of every canton in `src/store/runs.ts`, and update `README.md`

## Phase 9: Findings of the second review and a trial with 61 real companies

The user approved all four changes and the changed rule in FR-005.

- [x] T058 [US1] (tests role) Test the name with the street, and the name without its legal form with street and postcode, as evidence (US1/AC3 to AC5, FR-005) in `src/acceptance/us1-websites.spec.ts`, including what must not count: a street without a number, another house number, the name without its legal form with only the postcode or only the street
- [x] T059 [US4] (tests role) Test that a changed street has the website checked again (US4/AC4) in `src/acceptance/us4-resume.spec.ts`
- [x] T060 (tests role) Test that no login details reach the database (FR-014) in `src/acceptance/requirements.spec.ts`: compound names such as `access_token` and `user_password`, parameters in the fragment, an encoded address inside a parameter, and an email address with `+` before the `@` in a query. Harmless parameters such as `keyword`, `author` and `lang` stay
- [x] T061 (tests role) Test that an answer cut off in the middle is tried again in `src/sparql.spec.ts`, and that a page linked as "Impressum" is read rather than an earlier link that only has `/legal/` in its path in `src/acceptance/us1-websites.spec.ts`
- [x] T062 [US1] Implement the rules `name-and-street` and `name-and-street-other-uid` from research.md in `src/website/verify.ts`, allow them in `website_results.evidence_rule` in `src/store/migrations/0001_initial.sql` (never released, so it is changed in place), and pass on `companies.street` (depends on T058)
- [x] T063 [US4] Set `companies.website_due` when `companies.street` changed in `src/pipeline/import.ts` and `src/store/companies.ts` (depends on T059)
- [x] T064 Remove login details from addresses as research.md describes in `src/web/addresses.ts` (depends on T060)
- [x] T065 Try cut-off answers again in `src/sparql.ts` and prefer specific legal notice words over "legal" in `src/careers/career-links.ts` and `src/website/site-pages.ts` (depends on T061)

- [ ] T066 Make `cleanAddress` in `src/web/addresses.ts` take time in proportion to the length of the address, for deeply nested addresses and for long text without an `@`, with tests in `src/web/addresses.spec.ts`
- [ ] T067 [US1] Compare each line of the register's street by itself and leave out c/o and PO box lines in `src/website/verify.ts`, with tests in `src/website/verify-rules.spec.ts`

The real run in quickstart.md section 2 visits company websites, so the user starts it after merging. It measures SC-002 to SC-004 and is not a task here.

---

## Dependencies & Execution Order

- **Tests first**: the tests role does all its tasks (T001, T002, T004 to T012, T020 to T025, T037 to T039, T044, T045, T048 to T050) in one go before any implementation.
- **Setup → Foundational → stories → Polish**. T003 is needed before CI can pass.
- **US1** needs only the foundation. **US2** needs US1's websites. **US3** reads what US1 and US2 store, but can be tested with prepared results. **US4** extends US1's import and run loop and US2's career check.
- Tasks that change the same file (`src/pipeline/run.ts`, `src/store/results.ts`, `src/acceptance/edge-cases.spec.ts`, `src/acceptance/requirements.spec.ts`, `e2e/cli.spec.ts`) are done one after the other, even when they are in different stories.

## Parallel Examples

- **Foundational**: T013, T016 and T017
- **US1**: T026 and T029, then T027 and T028
- **US2**: T040 and T041
- **US3** and **US4**: T046 alongside T051 and T052

## Implementation Strategy

1. Setup, foundation and US1 give a usable first result: a canton's companies with verified websites.
2. US2 adds career pages, US3 the coverage figures, and US4 makes long runs practical.
3. Everything ships in one pull request, checked by `pnpm verify`.
