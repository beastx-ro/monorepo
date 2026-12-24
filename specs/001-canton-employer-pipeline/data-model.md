# Data Model: Canton Employer Pipeline

Postgres schema created by `packages/employer-directory/src/store/migrations/0001_initial.sql`. Names in `code` are
column names. TypeScript types with the same names in camelCase are in [contracts/library.md](./contracts/library.md).

No table holds page contents, page text, contact details or names of people found on websites (FR-014). Evidence is
the address of a page and the name of a rule.

## Enumerations

Stored as `text` with `CHECK` constraints, so only these values can be stored.

| Name             | Values                                                                                                                                                |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| website outcome  | `verified`, `group`, `unverified`, `not-found`, `not-allowed`, `needs-browser`, `failed`                                                              |
| evidence rule    | `uid`, `name-and-postcode`, `name-and-postcode-other-uid`, `name-and-street`, `name-and-street-other-uid`                                             |
| candidate source | `wikidata`, `guess`                                                                                                                                   |
| career outcome   | `found`, `not-found`, `not-allowed`, `needs-browser`, `failed`                                                                                        |
| platform         | `refline`, `umantis`, `successfactors`, `workday`, `softgarden`, `teamtailor`, `personio`, `smartrecruiters`, `greenhouse`, `lever`, `not-recognised` |
| failure reason   | `timeout`, `connection-error`, `server-error`, `rate-limited`, `too-large`, `robots-unavailable`                                                      |
| run status       | `running`, `completed`, `interrupted`, `failed`                                                                                                       |

`failed` as an outcome only appears when a company never had a completed check. Platform display names (Refline,
Umantis, SuccessFactors, Workday, softgarden, Teamtailor, Personio, SmartRecruiters, Greenhouse, Lever) are used in the
summary; the database holds the codes.

Reasons for completed outcomes, stored in `reason` so a person checking by hand can see why (not an enumeration in the
database, but the code only writes these): `no-candidates`, `no-dns`, `unreachable`, `http-<status>`, `excluded-site`,
`private-address`, `page-limit`, `robots`, `crawl-delay`, `no-identity-match`, `little-content`, `no-career-link`.

## companies

One row per company ever imported, identified by its register ID (FR-003).

| Column              | Type          | Notes                                           |
| ------------------- | ------------- | ----------------------------------------------- |
| `register_id`       | `text` PK     | EHRAID, e.g. `1198554`                          |
| `uid`               | `text` null   | `CHE242294601` (no separators)                  |
| `legal_name`        | `text`        |                                                 |
| `legal_form_code`   | `text`        | eCH-0097 code, e.g. `0107`                      |
| `legal_form_name`   | `text`        | German name from the register                   |
| `street`            | `text` null   |                                                 |
| `postcode`          | `text` null   | 4 digits                                        |
| `locality`          | `text` null   |                                                 |
| `municipality_id`   | `text`        | BFS number                                      |
| `municipality_name` | `text`        |                                                 |
| `canton`            | `text`        | code, e.g. `SH`                                 |
| `purpose`           | `text` null   |                                                 |
| `in_liquidation`    | `boolean`     | from the legal name                             |
| `registered`        | `boolean`     | false = "no longer registered"                  |
| `first_imported_at` | `timestamptz` |                                                 |
| `last_imported_at`  | `timestamptz` | last import that listed it                      |
| `website_due`       | `boolean`     | the website must be checked by the next run     |
| `career_due`        | `boolean`     | the career page must be checked by the next run |

Indexes: `(canton, registered)`, `(canton, municipality_name)`.

## website_results

At most one row per company: the latest completed check, plus the latest failed attempt after it.

| Column             | Type                  | Notes                                                                |
| ------------------ | --------------------- | -------------------------------------------------------------------- |
| `register_id`      | `text` PK, FK         |                                                                      |
| `outcome`          | website outcome       |                                                                      |
| `address`          | `text` null           | home page of the chosen candidate; null for `not-found` and `failed` |
| `candidate_source` | candidate source null |                                                                      |
| `evidence_page`    | `text` null           | page that decided it; for `verified` and `group` only                |
| `evidence_rule`    | evidence rule null    | for `verified` and `group` only                                      |
| `reason`           | `text` null           | why, for the other outcomes; the failure reason for `failed`         |
| `checked_at`       | `timestamptz`         | when the stored outcome was decided                                  |
| `failed_at`        | `timestamptz` null    | a later attempt that failed; cleared by a completed check            |
| `failed_reason`    | failure reason null   |                                                                      |

Constraint: `evidence_page` and `evidence_rule` are set exactly when `outcome` is `verified` or `group`.

## career_results

At most one row per company, only for companies whose website is `verified` or `group`.

| Column          | Type                | Notes                                          |
| --------------- | ------------------- | ---------------------------------------------- |
| `register_id`   | `text` PK, FK       |                                                |
| `outcome`       | career outcome      |                                                |
| `address`       | `text` null         | final address of the career page               |
| `platform`      | platform null       | set when `outcome` is `found` or `not-allowed` |
| `reason`        | `text` null         |                                                |
| `checked_at`    | `timestamptz`       |                                                |
| `failed_at`     | `timestamptz` null  |                                                |
| `failed_reason` | failure reason null |                                                |

## runs

| Column                 | Type               | Notes                                                     |
| ---------------------- | ------------------ | --------------------------------------------------------- |
| `id`                   | `bigint` identity  |                                                           |
| `canton`               | `text`             |                                                           |
| `full_recheck`         | `boolean`          | `--recheck` was given                                     |
| `status`               | run status         |                                                           |
| `started_at`           | `timestamptz`      |                                                           |
| `ended_at`             | `timestamptz` null |                                                           |
| `register_imported_at` | `timestamptz` null | when the register list was read; shown as the source date |
| `companies_to_check`   | `integer`          | due companies when checks started                         |
| `companies_done`       | `integer`          | updated as companies finish                               |
| `companies_failed`     | `integer`          |                                                           |
| `reason`               | `text` null        | why it stopped, for `failed`                              |

## schema_migrations

`version text PK`, `applied_at timestamptz`.

## Rules

### Import (every `run`)

The whole list is read before anything is written (US4 edge case: an incomplete list changes nothing). Then, in one
transaction:

1. Each listed company is inserted or updated by `register_id`. `registered = true`, `last_imported_at = now`,
   `in_liquidation` from the legal name.
2. New company not in liquidation → `website_due = true`.
3. Existing company whose `legal_name`, `street` or `postcode` changed and which isn't in liquidation → `website_due = true`
   (US4/AC4).
4. Company that left liquidation, or came back after being "no longer registered", and isn't in liquidation →
   `website_due = true`.
5. Every company of the canton that is `registered` but wasn't listed → `registered = false`. Its results are kept.
6. `--recheck` → `website_due = true` for every registered company not in liquidation (US4/AC3).

A company now listed in another canton is updated with that canton the next time that canton is imported. Until then it
counts as "no longer registered" in its old canton.

### Checks

A run checks the companies that are registered, not in liquidation and have `website_due` or `career_due`, in
`register_id` order, 8 at a time. The list is taken once, when checks start, so a failed company is tried once per run.

| Website check ends with                        | `website_results`                                                                  | Flags                                                                  |
| ---------------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| a completed outcome                            | replaced; `failed_at`, `failed_reason` cleared                                     | `website_due = false`; `career_due` = outcome is `verified` or `group` |
| failed, earlier completed result exists        | outcome, address, evidence and `checked_at` kept; `failed_at`, `failed_reason` set | `website_due` stays true                                               |
| failed, no earlier result                      | outcome `failed`, `reason` = failure reason, `checked_at` = now                    | `website_due` stays true                                               |
| interrupted before the website check completed | nothing written                                                                    | unchanged                                                              |

A company with only `career_due` (its website check completed, its career check failed or was interrupted) gets
`checkCareerPage` on the stored address. Its `website_results` row, including `checked_at`, doesn't change (US4/AC1).

The website result and its flags are written as soon as the website check completes, before the career search starts, so
an interruption during the career search doesn't lose them.

Career checks follow the same table with `career_results` and `career_due`. A completed website check whose outcome is
not `verified` or `group` deletes the company's career result (FR-006: never a career page for an unverified site).

A completed check always replaces the old result, even when it finds nothing (US4/AC3).

### Runs

- `run` takes one session-level advisory lock, the same for all cantons. If another process holds it, the command stops with exit
  code 1.
- A run row with status `running` whose lock nobody holds was left by a process that died. The next run, of any canton, marks it
  `interrupted` before starting its own.
- Ctrl-C (SIGINT) or SIGTERM: no new company starts, requests in flight are aborted, checks that didn't complete leave no trace, the run is marked `interrupted` and the command exits with code 130. Running again continues with the companies
  still due (US4/AC1), including a recheck that was interrupted, because the due flags persist.

### Summary

It considers only `registered` companies of the canton. Companies in liquidation are counted separately and are in no other count: a result kept from before the liquidation is left out of the website, career page, platform and failure counts too. A company is "not yet checked" when it isn't in liquidation and has no website result, or its
career check is due and it has no career result.
