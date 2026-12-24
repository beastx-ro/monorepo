# Research: Canton Employer Pipeline

Phase 0 of [plan.md](./plan.md). The user's answers settled the data store, candidate sources, package structure,
crawler identity and budget. This file records what was looked up to settle the rest, and why each choice was made.

Live queries were run once by hand on 2026-12-24 while planning, with the crawler identity below. Tests never make
them: see "Testing without the internet".

## Commercial register: LINDAS linked data

- **Decision**: Read the register from `https://lindas.admin.ch/query` (SPARQL 1.1, POST, `Accept:
application/sparql-results+json`), graph `<https://lindas.admin.ch/foj/zefix>`. A company belongs to a canton when its
  `<https://schema.ld.admin.ch/municipality>` has `schema:containedInPlace` a `<https://schema.ld.admin.ch/Canton>` whose
  `schema:alternateName` is the canton code ("SH"). The query also accepts companies whose municipality is linked to no
  canton but whose address has `schema:addressRegion` equal to the code.
- **Rationale**: Free, needs no credentials, and is published by the federal government from the same data as Zefix.
- **What a record looks like** (checked on Zazuko GmbH, a company, and on aggregate counts):
  - The company IRI is `https://register.ld.admin.ch/zefix/company/<EHRAID>`.
  - `schema:identifier` points to three `schema:PropertyValue` nodes, told apart by `schema:name`: `CompanyUID` (value
    `CHE242294601`, no separators), `CompanyCHID` and `CompanyEHRAID` (value `1198554`, the same number as in the IRI).
    The register ID used by this feature is the EHRAID.
  - `schema:legalName` holds the legal name. `schema:name` is present on some companies only, with language tags (fr, en
    and untagged): translations, not used.
  - `schema:additionalType` is an eCH-0097 legal form IRI such as `https://ld.admin.ch/ech/97/legalforms/0107`, whose
    `schema:name` is "Gesellschaft mit beschränkter Haftung GMBH / SARL" and `schema:identifier` is `0107`. Codes seen in
    SH: 0101, 0103, 0106, 0107, 0108, 0109, 0110, 0111, 0117, 0151.
  - `schema:address` points to a `schema:PostalAddress` with `streetAddress`, `postalCode`, `addressLocality` and
    `addressRegion` (canton code).
  - `schema:description` is the purpose (German or the language of the entry); 2,174 of AI's 2,213 companies have one.
  - Municipalities (`https://ld.admin.ch/municipality/<BFS number>`) are outside the zefix graph and have
    `schema:name`, `schema:identifier` (the BFS number), `schema:postalCode` and `schema:containedInPlace` (country,
    canton, district).
  - There is no website, industry, size, status or deletion field. The graph appears to hold only current entries, so a
    company that disappears from it is "no longer registered".
- **Counts**: SH has 6,699 companies, both by municipality and by `addressRegion`, and none of them has a different
  `addressRegion`. Four companies in the whole register have a municipality without a canton, which is why the query
  includes the `addressRegion` fallback.
- **Liquidation**: 303 SH legal names contain "liquid": 300 contain "in Liquidation" and one "in liquidazione". The spec's
  rule (legal name contains "in Liquidation", "en liquidation" or "in liquidazione", case-insensitive) matches the data.
- **Paging**: A query returning one row per company, with every field, took 5.3 s for 1,000 SH companies. Each of the
  1,000 companies appeared exactly once. The import pages with `ORDER BY ?company LIMIT 2000 OFFSET n`, groups rows by
  EHRAID in case a company has two values for a field, and first runs a `COUNT(DISTINCT ?company)` query with the same
  pattern. If the pages don't add up to the count, the import stops as "incomplete" and changes nothing.
- **Cantons**: The register lists 26 cantons with codes AG, AI, AR, BE, BL, BS, FR, GE, GL, GR, JU, LU, NE, NW, OW, SG,
  SH, SO, SZ, TG, TI, UR, VD, VS, ZG and ZH. They are hard-coded with their names so that an unknown canton is rejected
  before any request is made.
- **Alternatives considered**: The Zefix REST API needs credentials that are issued on request. Downloading the
  cantonal SOGC/SHAB bulk files would mean rebuilding the register from notices.

### Query results

The queries project these variables, and test fixtures use the same names. All values are strings; optional ones are
left out of a binding when missing.

| Query     | Variables                                                                                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| count     | `count`                                                                                                                                                                              |
| companies | `company` (IRI), `uid?`, `legalName`, `legalFormCode`, `legalFormName`, `street?`, `postcode?`, `locality?`, `municipalityId`, `municipalityName`, `municipality?` (IRI), `purpose?` |
| Wikidata  | `uid` (`CHE-123.456.789`), `website` (IRI)                                                                                                                                           |

The register ID is the last path segment of `company`. The canton is the one asked for. Example binding:

```json
{
  "company": {
    "type": "uri",
    "value": "https://register.ld.admin.ch/zefix/company/1"
  },
  "uid": { "type": "literal", "value": "CHE123456789" },
  "legalName": { "type": "literal", "value": "Muster Metallbau AG" },
  "legalFormCode": { "type": "literal", "value": "0106" },
  "legalFormName": { "type": "literal", "value": "Aktiengesellschaft" },
  "postcode": { "type": "literal", "value": "8200" },
  "municipalityId": { "type": "literal", "value": "2939" },
  "municipalityName": { "type": "literal", "value": "Schaffhausen" }
}
```

## Official websites from Wikidata

- **Decision**: Once per run, one query to `https://query.wikidata.org/sparql` gets every `(P4829 Swiss UID, P856
official website)` pair, about 3,200 rows, and keeps them in memory, keyed by the UID without separators. Wikidata
  writes UIDs as `CHE-105.909.036`.
- **Rationale**: One request instead of one per company, well within Wikidata's usage policy.
- **If it fails**: The run stops with the reason before any company is checked, as when the register can't be reached.
  Otherwise a completed check without Wikidata could replace a verified website with "not found".
- **Alternatives considered**: One query per company would mean thousands of requests for about 3,000 hits in the whole
  country.

## Guessing websites from the legal name

- **Decision**: `guessCandidates(company)` returns at most 30 home page addresses:
  1. **Name**: remove the liquidation suffix and legal-form words (AG, SA, GmbH, Sàrl, S.à r.l., Sagl, Ltd, LLC, Inc,
     KlG, KG, & Co., Genossenschaft, Société coopérative, Stiftung, Fondation, Verein, Association,
     Einzelunternehmen) and anything after the first comma or opening parenthesis.
  2. **Letters**: lower-case, keep letters and digits. Two spellings: "long" (ä → ae, ö → oe, ü → ue) and "plain"
     (ä → a, ö → o, ü → u). In both, ß → ss and other diacritics are removed.
  3. **"&"**: replaced by "und", "et", "e", "and" and nothing, in that order.
  4. **Full labels**, in this order: the long spelling with each "&" word, joined ("mustermetallbau") and then
     hyphenated ("muster-metallbau"); the long spelling hyphenated with the legal form, "&" as "und"
     ("muster-metallbau-ag"); the plain spelling with each "&" word, joined and then hyphenated.
  5. **Short labels**, in this order: the name without the words of the company's municipality or locality (a canton
     in parentheses, as in "Wald (ZH)", is ignored); the name without its last word. Each in the long and then the
     plain spelling, joined and then hyphenated, "&" as "und". An "&" left at the end is removed. A one-word name has
     no short labels, and labels under 3 characters are dropped.
  6. **Addresses**, in this order: all full labels on `.ch`; the first three full labels on `.swiss`, then on `.com`;
     the short labels on `.ch`. Duplicates and labels over 63 characters are dropped before counting, and the list is
     cut at 30.

  | Company in Schaffhausen          | Addresses | Examples, in order                                                                                                                            |
  | -------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
  | Refline AG                       | 6         | `refline.ch`, `refline-ag.ch`, `refline.swiss`, `refline-ag.swiss`, `refline.com`, `refline-ag.com` (all)                                     |
  | Müller Metallbau Schaffhausen AG | 15        | first `muellermetallbauschaffhausen.ch`; last four `muellermetallbau.ch`, `mueller-metallbau.ch`, `mullermetallbau.ch`, `muller-metallbau.ch` |
  | Dupont & Fils SA                 | 18        | first `dupontundfils.ch`, `dupont-und-fils.ch`, `dupontetfils.ch`, `dupont-et-fils.ch`; last `dupont.ch`                                      |
  | Müller & Söhne Metallbau AG      | 30 (cut)  | first `muellerundsoehnemetallbau.ch`; last `mullerundsohne.ch`                                                                                |

  Each address is `https://<label>.<tld>/`. A host without DNS records is skipped without counting as a page. A host
  whose HTTPS connection is refused or fails the TLS handshake is tried once more over `http://`.

- **Order of candidates**: Wikidata's websites first, then the guesses. The search stops at the first verified website,
  or when the page budget is used up.
- **Rationale**: Most Swiss SME websites use the company's name on `.ch`. Every candidate must pass the verification
  rules, so a wrong guess costs page visits, not accuracy. Addresses that don't exist cost only a DNS lookup. Short names are more likely to belong to someone else, so they come last and can't use up the pages of better guesses.
- **Alternatives considered**: Search engines and paid APIs are excluded by the user. Certificate transparency logs and
  DNS zone data were not allowed by the user's answer.

## Verification rules

- **Decision**: For each candidate, fetch its home page and, if they are linked from it, one legal notice page and one
  contact page on the same site (same host after redirects, or the same host with or without `www.`).
  - Legal notice link text or path: impressum, imprint, legal notice, mentions légales, informations légales, note
    legali, colophon, rechtliche hinweise, legal. The bare word "legal" counts only when no link matches one of the others: a
    shop's warranty terms can be under `/legal/` too.
  - Contact link text or path: kontakt, contact, contatti, contatto, kontaktieren.
  - Text is the visible text of the page (no `script`, `style`, `template` or `noscript`), with NFKC normalisation,
    lower-case, diacritics removed, every run of whitespace, punctuation and dashes turned into one space.
  - **UID found**: the company's UID appears in the raw text in any common spelling: `CHE-123.456.789`, `CHE123456789`,
    `CHE 123 456 789`, `CHE-123456789`, optionally followed by MWST, TVA, IVA or VAT. Any other `CHE` number with 9
    digits in these spellings is "another UID".
  - **Name and postcode together**: the normalised legal name, without the liquidation suffix, and the company's 4-digit
    postcode as a separate word both appear on the same page.
  - **Name and street together**: on the same page, either the normalised legal name and the street with its house
    number, or the name without its legal form, the street with its house number and the postcode. The street is
    compared like the name, with `str.`, `strasse` and `straße` counting as the same, also at the end of a word. A
    street without a number doesn't count. The register can hold several lines, such as a c/o line before the street: each
    line is compared by itself, and lines with c/o or a PO box (Postfach, case postale, casella postale) don't count. Only a legal form at the end of the name is left out (AG, SA, GmbH, Sàrl,
    Sagl, KlG, KmG, SNC, Ltd, Limited, LLC), and only if a name remains.
  - Over the checked pages of one candidate: the company's UID on any page → **verified**, rule `uid`, evidence that
    page. Otherwise name and postcode together on a page and no UID on any checked page → **verified**, rule
    `name-and-postcode`. Otherwise name and postcode together on a page and only other UIDs → **group website**, rule
    `name-and-postcode-other-uid`. If no page shows name and postcode together, the same applies to name and street
    together, with the rules `name-and-street` and `name-and-street-other-uid`. Otherwise **unverified**.
- **Excluded sites**: candidates whose final address, after redirects, is on a social network (facebook.com,
  instagram.com, linkedin.com, x.com, twitter.com, youtube.com, tiktok.com, xing.com), a business directory (zefix.ch,
  zefix.admin.ch, moneyhouse.ch, local.ch, search.ch, help.ch, easymonitoring.ch, monetas.ch, firmenwissen.ch,
  companyhouse.ch, northdata.com, northdata.de) or a domain parking or sale service (sedo.com, dan.com, afternic.com,
  hugedomains.com, bodis.com, parkingcrew.net, above.com), or whose home page says the domain
  is for sale or parked ("domain is for sale", "diese domain kann gekauft werden", "domain parking", "ce domaine est à
  vendre", "questo dominio è in vendita"), are never verified. They are dropped like an unreachable candidate. The list
  is in `src/website/excluded-sites.ts`.
- **Combining candidates** into one website result, best first: verified, group website, failed (a candidate failed
  for a temporary reason, so the check didn't complete), unverified, needs a browser, not allowed, not found.
- **Needs a browser**: a home page with less than 200 characters of visible text and at least one `script` element,
  and no legal notice or contact link.
- **Not allowed**: `robots.txt` disallows the home page for the crawler, the home page answers 401, 403 or 451, or
  `Crawl-delay` is more than 10 seconds.

## Career pages and recruitment platforms

- **Decision**: On a verified or group website, look for links on the pages already fetched (home, legal notice,
  contact) whose text or path matches a career keyword. Whole words only. Pick the best in this order: career page words (karriere, arbeiten bei, carrière, carrières, travailler chez, rejoignez-nous, carriera, carriere, lavora con noi, careers, career, join us, work with us), then job list words (all others), then lehrstellen. Ties: a match in the link text before one only in the path, then home page before legal notice before contact page, then the first in the page. Follow it,
  across domains, and store the final address.
  - de: karriere, jobs, stellen, stellenangebote, offene stellen, stellenmarkt, jobangebote, arbeiten bei, lehrstellen
  - fr: carrière, carrières, emplois, offres d'emploi, postes vacants, travailler chez, rejoignez-nous, recrutement
  - it: carriera, carriere, lavora con noi, offerte di lavoro, posizioni aperte, posti vacanti
  - en: careers, career, jobs, vacancies, join us, work with us, open positions
- **Platforms**: detected from the career page's address, then `iframe` sources, then `script` sources, then link
  addresses on the career page, in that order. The career link's own address counts as the career page's address.

  | Platform        | Host patterns (any subdomain)                                      |
  | --------------- | ------------------------------------------------------------------ |
  | Refline         | `refline.ch`                                                       |
  | Umantis         | `umantis.com`                                                      |
  | SuccessFactors  | `successfactors.com`, `successfactors.eu`, `sapsf.com`, `sapsf.eu` |
  | Workday         | `myworkdayjobs.com`, `myworkdaysite.com`, `myworkday.com`          |
  | softgarden      | `softgarden.io`, `softgarden.de`                                   |
  | Teamtailor      | `teamtailor.com`, `teamtailor-cdn.com`                             |
  | Personio        | `personio.de`, `personio.com`                                      |
  | SmartRecruiters | `smartrecruiters.com`                                              |
  | Greenhouse      | `greenhouse.io`                                                    |
  | Lever           | `lever.co`                                                         |

  None of these → "not recognised". The table is in `src/careers/platforms.ts`.

- **Outcomes**: found (with address, and platform or "not recognised"), not found, not allowed (address from the link,
  platform from that address alone, page not visited), needs a browser (same rule as for websites, unless a platform
  is recognised from the address), failed.
- **Alternatives considered**: Trying well-known paths (`/karriere`, `/jobs`) without a link. The spec says "linked
  from", and guesses would use up the page budget.

## Fetching politely and safely

- **Identity**: `User-Agent: beastx-employer-directory/<package version> (+https://github.com/beastx-ro/monorepo)`.
  The `robots.txt` product token is `beastx-employer-directory`. No personal details.
- **robots.txt**: fetched once per host and run, before the first page, with `robots-parser`. 2xx: rules apply. 4xx except 429: everything allowed. 401, 403 and the other 4xx on `robots.txt` don't decide anything: the page's own response does. 429, 5xx, a timeout or a reset connection: the website check fails with `robots-unavailable`. If the connection is refused or the TLS handshake fails, `robots.txt` is tried over `http://`, and the page then uses the same scheme; if that is refused too, the candidate is `unreachable`, not failed.
  `Crawl-delay` up to 10 s is respected. `robots.txt` requests don't count as pages.
- **Limits** (FR-010): at most one request per second per host (hosts with and without `www.` share a slot), at most 10
  pages per company, 10 s per page (the time of all requests in its redirect chain together, without the waits for the rate limit and `robots.txt`; `robots.txt` has its own 10 s), redirects followed by hand up to 5 hops, 2 MB per body. A redirect chain counts
  as one page, and every hop waits its turn. The website search stops when 8 pages are used, so that the career search
  has at least 2.
- **Stored addresses**: before an address is stored, its user name and password are removed, and so is every query
  parameter whose name or value, as written or decoded, contains an email address, and every query parameter that holds
  login details. A name holds login details when one of its words is user, username, login, pass, passwd, password, pwd,
  token, secret, auth, credential, credentials or apikey, or when it has the words api key or access key. Words are
  split at `_`, `-`, `.` and capital letters, in any case, so `access_token`, `userPassword` and `apiKey` are removed
  and `keyword` and `author` stay. A parameter whose decoded value is itself an address with such a parameter is
  removed. A fragment with parameters follows the same rules. An address with an email address in its path or fragment
  is cut before that segment. Everything else stays, because some platforms need the query. The time this takes grows in
  proportion to the length of the address, however deeply addresses are nested in it, because any website can choose it;
  a parameter nested too deeply to check is removed.
- **Private networks**: every host name is resolved first, and the request goes to the resolved address (the address is
  pinned, so the name can't resolve differently between check and request). If any address of a host is not a public
  unicast address (`ipaddr.js` range other than `unicast`: loopback, private, link-local, carrier-grade NAT, multicast,
  reserved, unspecified, IPv4-mapped private), the host is never contacted. The same check runs for every redirect hop.
  IP literals in addresses are checked the same way.
- **Failures** (reason codes): `timeout`, `connection-error` (reset or closed early), `server-error` (5xx),
  `rate-limited` (429), `too-large`, `robots-unavailable`. These are temporary, so the check doesn't complete. A host
  without DNS records, a connection refused or a TLS failure on both schemes, 404 and the other 4xx not listed under "Not
  allowed" are not failures: the candidate is simply not found.
- **Concurrency**: 8 companies at a time, a constant. Rough budget for SH: about 6,400 checked companies, at most 10
  pages each at one per second per host, plus timeouts, is about 15 s per company, so about 3.5 hours at 8 in
  parallel. Pages that time out take 10 s each, so many slow sites make it longer. SC-004's 24 hours leave room for
  that, and the first real run measures it. At the same rate ZH, with about 139,000 companies, takes about 3 days.
- **HTTP client**: `node:http` and `node:https` with the `lookup` option pinned to the checked address, gzip, deflate
  and brotli decoded with `node:zlib`, and charset from `Content-Type` or `<meta charset>` decoded with `TextDecoder`. No
  dependency.
- **Alternatives considered**: global `fetch` can't pin the resolved address and follows redirects without letting each
  hop be checked. `undici` with a custom `connect.lookup` would work too, but adds a dependency for no gain.

## Storage

- **Decision**: Postgres (user's answer), through `pg` (node-postgres), which reads `PGHOST`, `PGUSER`, `PGPASSWORD` and
  `PGPORT`. The database name is `EMPLOYER_DIRECTORY_DATABASE`, default `employer_directory`, and `PGDATABASE` is
  ignored so that the shared `postgres` database is never used by accident. Every command creates the database if it is
  missing (connecting to `postgres` to do so) and applies pending migrations.
- **Migrations**: numbered SQL files in `src/store/migrations/`, applied in order inside one transaction under a
  Postgres advisory lock and recorded in `schema_migrations`. There is one migration, `0001_initial.sql`, in this feature.
- **Runs**: one session-level advisory lock for all cantons prevents two runs at once, because the rate limit per host is kept in the process. Postgres releases it when
  the process dies, so a crashed run never blocks the next.
- **Alternatives considered**: An ORM or migration tool (node-pg-migrate, Kysely, Drizzle) is more than one table set
  and one migration needs.

## HTML parsing

- **Decision**: `cheerio` (parse5 underneath) for visible text, links with their text, `iframe` and `script` sources,
  `<base href>` and `<meta charset>`.
- **Alternatives considered**: `htmlparser2` alone is smaller but needs a hand-written walker for text extraction.
  Regular expressions break on real pages.

## Running the command

- **Decision**: Node 26 runs the TypeScript sources directly, as `packages/workflow` already does:
  `node packages/employer-directory/src/bin.ts <command>`. The package uses `.ts` import extensions,
  `erasableSyntaxOnly` and `verbatimModuleSyntax`. `build` emits declarations only and typechecks.
- **Rationale**: No bundling step between editing and running. Long runs get Ctrl-C directly, without Nx in between.

## Testing without the internet

- **Decision**: Every external service is behind an interface that the pipeline receives from `main(argv, deps)`:
  - `RegisterSource` and `WebsiteDirectory`: acceptance tests pass prepared in-memory registers and Wikidata maps.
  - `SparqlTransport`: unit tests of `createLindasRegister` and `createWikidataDirectory` pass a function that returns
    response bodies shaped like the recorded ones above, with made-up companies, and check the queries' paging,
    grouping, liquidation detection, count check and error handling.
  - `Network` (`lookup` and `get`): acceptance tests pass an in-process fake web. It maps host names to addresses and
    `(address, host, path)` to responses, and records every request with its time. It can delay or hang a response,
    and answer `robots.txt`.
  - `CrawlLimits`: tests pass short intervals and timeouts (for example 20 ms and 200 ms) so that politeness and
    timeouts are checked in milliseconds. A unit test checks that `DEFAULT_LIMITS` are the spec's values.
- **Postgres**: each test file creates its own database, `employer_directory_test_<random>`, and drops it afterwards.
  CI gets a Postgres 18 service in `.github/workflows/ci.yml` (approved by the user).
- **e2e**: Playwright's test runner, without a browser, starts the command as a child process: the real entry for
  commands that don't go online (help, unknown canton, summary), and `e2e/support/launch.ts` for `run`. The
  launcher calls the same `main` with substitutes built from a scenario file.
- **Alternatives considered**: Local HTTP servers for the fake web would need port 443 and certificates, or a test-only
  switch in the production code that lets it reach loopback addresses. An HTTP proxy has the same problem with
  private-address checks.
