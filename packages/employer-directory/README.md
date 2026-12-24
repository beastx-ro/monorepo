# @beastx/employer-directory

The first step towards a directory of Swiss employers and their career pages. For one canton it imports every company
of the commercial register, finds and verifies each company's own website, finds its career page and recognises the
recruitment platform behind it, and keeps the results in Postgres.

Only free sources are used: the register's linked data (LINDAS), Wikidata, and the companies' own websites.

## Commands

```sh
node packages/employer-directory/src/bin.ts run <canton> [--recheck]
node packages/employer-directory/src/bin.ts summary <canton>
node packages/employer-directory/src/bin.ts --help
```

- `run SH` reads the register, stores the companies and checks the ones that are due. It can be interrupted with Ctrl-C
  and run again: completed checks aren't repeated, failed ones are tried again, and changes in the register are picked
  up. `--recheck` checks every company again.
- `summary SH` prints how much of the canton is covered. Companies in liquidation are counted but not checked.

The canton is a two-letter code (`SH`), in any case. Exit codes: 0 done, 1 stopped (register or Wikidata unreachable, a
run of the canton already in progress, no results yet), 2 usage error, 130 interrupted.

A run visits company websites: one request per second per host, at most 10 pages per company, `robots.txt` respected,
private networks never contacted. It identifies itself as
`beastx-employer-directory/<version> (+https://github.com/beastx-ro/monorepo)`.

## Database

Postgres, reached with the `PG*` environment variables. The database is named in `EMPLOYER_DIRECTORY_DATABASE` (default
`employer_directory`; `PGDATABASE` is ignored). Every command creates it if it is missing and applies the migrations in
`src/store/migrations/`. Tables: `companies`, `website_results`, `career_results`, `runs`, `schema_migrations`. No page
contents, contact details or names of people found on websites are stored.

## Development

```sh
pnpm nx run employer-directory:test   # unit and acceptance tests, against Postgres, no internet
pnpm nx run employer-directory:e2e    # the command line as a child process
```

Tests create their own `employer_directory_test_*` databases and drop them. Design documents are in
`specs/001-canton-employer-pipeline/`.
