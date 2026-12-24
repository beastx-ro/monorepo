# Quickstart: Canton Employer Pipeline

How to check that the feature works, in the dev container. Commands and output formats are in
[contracts/cli.md](./contracts/cli.md); the data is described in [data-model.md](./data-model.md).

## Prerequisites

- The dev container, with Postgres reachable through `PGHOST`, `PGUSER` and `PGPASSWORD`.
- `pnpm install` has run. In a worktree, every Nx command starts with `unset NX_WORKSPACE_ROOT_PATH &&`.

## 1. Automated checks (no internet, no cost)

```sh
unset NX_WORKSPACE_ROOT_PATH && pnpm nx run-many -p employer-directory -t lint typecheck test build e2e
unset NX_WORKSPACE_ROOT_PATH && pnpm verify
```

Expected: all pass. Each test file creates and drops its own `employer_directory_test_<random>` database. Afterwards
none should be left:

```sh
psql -Atc "select datname from pg_database where datname like 'employer_directory_test_%'"
```

The tests cover every acceptance scenario and edge case in the spec against a prepared register and prepared websites
(the `test` target), and the command line as a child process (the `e2e` target).

## 2. A real run on a small canton

This is the only step that goes online. It uses the free LINDAS and Wikidata endpoints and visits company websites as
`beastx-employer-directory`. Use your own database so that other worktrees aren't affected:

```sh
export EMPLOYER_DIRECTORY_DATABASE=employer_directory_try
node packages/employer-directory/src/bin.ts run XX        # unknown canton: lists the valid ones, exit 2
node packages/employer-directory/src/bin.ts run AI        # about 2,200 companies
```

Expected on stderr: the register line with the company count (about 2,213 on 2026-12-24), "checking <n> companies",
progress lines at most every 5 seconds, and "finished".

Interrupt and resume (US4/AC1): press Ctrl-C during the checks. The command says "interrupted" and exits with 130.
Running it again says "checking <m> companies", where m is what was left.

```sh
node packages/employer-directory/src/bin.ts summary AI
```

Expected: the summary names the register as its source and shows the shares of "companies in the shares".

To measure SC-004, run the first real canton, Schaffhausen (about 6,700 companies), without interrupting it, and check that it took less than 24 hours:

```sh
node packages/employer-directory/src/bin.ts run SH
psql "$EMPLOYER_DIRECTORY_DATABASE" -c "select status, companies_done, companies_failed, ended_at - started_at as duration from runs where canton = 'SH' order by id desc limit 1"
```

Hand checks for SC-002 and SC-003, on that run: draw 100 random addresses of each kind from the database, and open each one:

```sh
psql "$EMPLOYER_DIRECTORY_DATABASE" -c "select c.legal_name, c.postcode, w.address, w.evidence_page from companies c join website_results w using (register_id) where c.registered and w.outcome = 'verified' order by random() limit 100"
psql "$EMPLOYER_DIRECTORY_DATABASE" -c "select c.legal_name, k.address, k.platform from companies c join career_results k using (register_id) where c.registered and k.outcome = 'found' order by random() limit 100"
```

## 3. Clean up

```sh
psql -c "drop database if exists employer_directory_try"
```
