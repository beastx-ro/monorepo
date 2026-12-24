# Contract: `employer-directory` command line

```sh
node packages/employer-directory/src/bin.ts <command> [options]
```

The package also declares it as `bin` `employer-directory`. The command line is checked first: `--help` and usage errors, an unknown canton included, never touch the database. Every valid command then connects to Postgres with the `PG*`
environment variables and the database named in `EMPLOYER_DIRECTORY_DATABASE` (default `employer_directory`). It
creates the database if it is missing and applies pending migrations first.

Output for people goes to stdout (summary) and stderr (progress, warnings, errors). Canton codes are accepted in any
case and printed in upper case.

## Exit codes

| Code | Meaning                                                                                                                      |
| ---- | ---------------------------------------------------------------------------------------------------------------------------- |
| 0    | done                                                                                                                         |
| 1    | stopped: register or Wikidata unreachable or incomplete, database error, another run in progress, canton never run (summary) |
| 2    | usage: unknown command or option, missing argument, unknown canton                                                           |
| 130  | interrupted with Ctrl-C or SIGTERM                                                                                           |

## Errors common to all commands

- Unknown canton (edge case), before any request or database change, exit 2, on stderr:

  ```text
  Unknown canton "XY". Valid cantons: AG, AI, AR, BE, BL, BS, FR, GE, GL, GR, JU, LU, NE, NW, OW, SG, SH, SO, SZ, TG, TI, UR, VD, VS, ZG, ZH
  ```

- `--help` or no command: usage on stdout, exit 0 (`--help`) or 2 (no command).

## `run <canton> [--recheck]`

Imports the canton's companies from the register, then checks websites and career pages of the companies that are due
(see [data-model.md](../data-model.md#rules)).

| Option      | Meaning                                                                                |
| ----------- | -------------------------------------------------------------------------------------- |
| `--recheck` | check every registered company of the canton that isn't in liquidation again (US4/AC3) |

stderr, in this order (`<C>` is the canton code; numbers are plain integers):

```text
<C>: reading the register
<C>: <n> companies in the register: <new> new, <changed> changed, <removed> no longer registered, <liquidation> in liquidation
<C>: checking <due> companies
<C>: <done> done, <left> left, <failed> failed
...
<C>: finished: <done> done, <left> left, <failed> failed
```

- The progress line (`<done> done, <left> left, <failed> failed`) is printed after the first company finishes and then
  at most every 5 seconds (FR-015). `failed` counts companies whose website or career check failed in this run.
- Interrupted: `<C>: interrupted: <done> done, <left> left, <failed> failed. Run again to continue.`, exit 130.
- Register unreachable, incomplete list or Wikidata unreachable: `<C>: stopped: <reason>`, exit 1, and no company is
  changed (edge case). `<reason>` is one of `register unreachable (<detail>)`, `register list incomplete (<got> of
<expected> companies)`, `Wikidata unreachable (<detail>)`.
- Another run in progress on the same database, whatever its canton: `<C>: another run is in progress`, exit 1. `summary` works during a run.
- The run's lock is lost, for example because its database connection ended: `<C>: stopped: <reason>`, exit 1, and nothing more is stored.

## `summary <canton>`

Prints the coverage of the canton's registered companies to stdout (US3/AC1, FR-013, SC-006). Exit 1 with
`<C>: no results yet; run "run <C>" first` if the canton was never imported.

Exact lines, in this order. `<share>` is `count / companies in the shares × 100` with one decimal and a `.` (for example
`18.8%`, `0.0%` when the denominator is 0):

```text
Canton <C> (<canton name>)
Source: Swiss commercial register (Zefix), linked data from lindas.admin.ch, read <YYYY-MM-DD>
Companies: <n>
In liquidation, not in the shares: <n>
Companies in the shares: <n>
Verified website: <n> (<share>)
Group website: <n> (<share>)
Unverified website: <n> (<share>)
No website found: <n> (<share>)
Website not allowed: <n> (<share>)
Website needs a browser: <n> (<share>)
Career page: <n> (<share>)
Career page on Refline: <n> (<share>)
Career page on Umantis: <n> (<share>)
Career page on SuccessFactors: <n> (<share>)
Career page on Workday: <n> (<share>)
Career page on softgarden: <n> (<share>)
Career page on Teamtailor: <n> (<share>)
Career page on Personio: <n> (<share>)
Career page on SmartRecruiters: <n> (<share>)
Career page on Greenhouse: <n> (<share>)
Career page on Lever: <n> (<share>)
Career page, platform not recognised: <n> (<share>)
Not yet checked: <n>
Failed website checks: <n>
Failed website checks (<reason>): <n>
Failed career page checks: <n>
Failed career page checks (<reason>): <n>
```

- "Companies" counts registered companies; "no longer registered" ones are left out everywhere (US4/AC2). Companies in liquidation are only in "Companies" and "In liquidation", even if they have results from before.
- The website and career counts use the stored outcome. A company whose last attempt failed but which keeps an earlier
  completed result is counted under that result and also under "Failed … checks" (US4/AC5).
- "Career page" counts career outcomes `found` and `not-allowed` (both have an address).
- "Not yet checked": not in liquidation, and no website result, or a verified or group website and no career result.
- "Failed … checks" counts companies whose website (career) outcome is `failed` or whose `failed_at` is set. A line per
  reason follows, in the order of the failure reasons in [data-model.md](../data-model.md), only for reasons with a
  count above 0.
- The read date is the `register_imported_at` of the canton's latest run that read the register.
