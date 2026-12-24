# Feature Specification: Canton Employer Pipeline

**Feature Branch**: `001-canton-employer-pipeline`

**Created**: 2026-12-24

**Status**: Draft

**Input**: User description: "The first step towards a comprehensive directory of Swiss employers and their career pages, starting from the official business register. For one canton, import every registered company, find and verify its official website, find its career page and identify its recruitment platform (ATS), and store the results. Employers matter even when they aren't hiring. Run by the team from the command line, using free lookups only."

## Clarifications

### Session 2026-12-24

- Q: If a subsidiary appears only on its parent group's site, does that site count as its verified website? → A: Yes, as a separate "group website" result, if it shows the subsidiary's legal name together with its address. Career pages are looked for and the summary counts these separately.
- Q: Are companies in liquidation checked for websites and career pages? → A: No. They are imported and marked "in liquidation", but not checked. They are left out of the coverage percentages and their number is shown separately.
- Q: Does a company keep its last good result when a recheck fails for a temporary reason? → A: Yes, with its original date and the failed recheck recorded next to it. The next run tries again. A completed check always replaces the old result, even if it finds nothing.
- Q: May runs of two cantons overlap? → A: No. Only one run at a time, so that the limit of one visit per second holds for websites that companies of both cantons use.
- Q: A trial with 61 real companies missed correct websites that leave out the legal form or show another postcode than the register. Does the street count as evidence? → A: Yes. The legal name with the street and house number is enough, and so is the name without its legal form with the street, house number and postcode.
- Q: Is a spreadsheet export needed? → A: No. The results stay in the database, and the summary shows the coverage.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Find the verified websites of a canton's companies (Priority: P1)

A maintainer names a canton. The system imports every company registered there from the official commercial register, then looks for each company's own website with free methods and keeps it only when the site itself shows that it belongs to that company.

**Why this priority**: Everything else in the directory depends on knowing which companies exist and which website is really theirs.

**Independent Test**: Run the pipeline for a canton against a prepared register and prepared websites, and check which companies are stored and which websites are verified.

**Acceptance Scenarios**:

1. **Given** a canton with registered companies of several legal forms, **When** the maintainer runs the pipeline for it, **Then** every one of them is stored once with its register ID, UID, legal name, legal form, address, municipality, canton and purpose (where the register has them), and companies in other cantons are not.
2. **Given** a candidate website that shows the company's UID on its home, legal notice or contact page, **When** it is checked, **Then** it is stored as the company's verified website, with the page and the rule that verified it.
3. **Given** a candidate website that shows the company's name and address together (FR-005) on one of those pages, but no UID at all, **When** it is checked, **Then** it is stored as verified in the same way.
4. **Given** a candidate website that shows the company's name and address together, but only other companies' UIDs, **When** it is checked, **Then** it is stored as the company's "group website", with the page and rule, and not as a verified website of its own.
5. **Given** a candidate website that shows neither the company's UID nor its name and address together, **When** it is checked, **Then** it is stored as "unverified" and is not presented as the company's website.
6. **Given** a company with no reachable candidate website, **When** it is checked, **Then** its website is "not found" and the company stays in the results.
7. **Given** a company whose legal name in the register shows that it is in liquidation ("in Liquidation", "en liquidation", "in liquidazione"), **When** the pipeline runs, **Then** it is stored and marked "in liquidation", and no website or career page is looked for.

---

### User Story 2 - Find career pages and recruitment platforms (Priority: P2)

For each company with a verified or group website, the system finds the career page, whether or not it lists openings, and identifies the recruitment platform behind it.

**Why this priority**: This is what sets the directory apart from a company register, but it needs Story 1's verified websites.

**Independent Test**: Run the pipeline for companies whose prepared websites have different kinds of career pages, and check the stored career pages and platforms.

**Acceptance Scenarios**:

1. **Given** a verified website that links to a career page in German, French, Italian or English, **When** it is checked, **Then** the career page's address is stored, even if the page lists no openings.
2. **Given** a verified website whose career link leads to another domain, such as a recruitment platform or a parent company, **When** it is checked, **Then** the address it leads to is stored as the career page.
3. **Given** a career page that is hosted on, embeds or links to a supported recruitment platform, **When** it is checked, **Then** the platform's name is stored.
4. **Given** a career page with no supported platform, **When** it is checked, **Then** the platform is "not recognised".
5. **Given** a verified website without a career page, **When** it is checked, **Then** the career page is "not found" and the company stays in the results.
6. **Given** a company with a group website, **When** it is checked, **Then** its career page and platform are looked for in the same way.
7. **Given** a company with neither a verified nor a group website, **When** the pipeline runs, **Then** no career page is looked for.

---

### User Story 3 - See the coverage (Priority: P3)

The maintainer sees a summary of how much of the canton was covered.

**Why this priority**: The team needs the results to judge quality and decide what to build next, but they are only useful once Stories 1 and 2 fill them.

**Independent Test**: With stored results, open the summary and compare it with the stored results.

**Acceptance Scenarios**:

1. **Given** a canton that has been processed, **When** the maintainer asks for its summary, **Then** they see the number of companies, and the number and share with a verified website, a group website, an unverified website, no website, a career page and each recruitment platform, plus the number not yet checked and the number of failed checks by reason. Companies in liquidation are shown as a separate number and left out of the shares.

---

### User Story 4 - Stop, resume and refresh (Priority: P4)

A run over a whole canton takes hours. The maintainer can interrupt it and continue later, and can run it again to pick up changes in the register.

**Why this priority**: The first three stories work without it on a small canton, but larger cantons and later updates aren't practical without it.

**Independent Test**: Interrupt a run and resume it, then change the prepared register and run it again, checking what was repeated and what changed.

**Acceptance Scenarios**:

1. **Given** a run that was interrupted, **When** the maintainer runs the same canton again, **Then** it continues with the companies not yet checked and doesn't repeat completed checks.
2. **Given** a processed canton and a register with new, changed and removed companies, **When** the maintainer runs it again, **Then** new companies are added and checked, changed details are updated, and removed companies are kept but marked "no longer registered" and left out of summaries.
3. **Given** a processed canton, **When** the maintainer asks for a full recheck, **Then** every registered company that isn't in liquidation is checked again, and each completed check replaces the old result, even if it finds nothing.
4. **Given** a company whose legal name, street or postcode changed in the register, and which isn't in liquidation, **When** the canton is run again, **Then** its website and career page are checked again.
5. **Given** a company with a stored result from a completed check, **When** a recheck fails, for example because the website times out, **Then** the stored result and its date are kept, the failed recheck is recorded with its date and reason, and the next run tries again.

---

### Edge Cases

- The canton doesn't exist: the pipeline stops, says so and lists the valid cantons.
- Another run is still in progress, of the same or another canton: the second run is refused with a message and changes nothing. Websites shared by companies of two cantons are then never visited faster than FR-010 allows.
- The register can't be reached or returns an incomplete list: the pipeline stops with the reason, and no company is marked "no longer registered".
- A website times out or returns an error: the reason is stored, any earlier result is kept, and the pipeline continues with the next company. The next run tries failed checks again.
- A website asks automated visitors to stay away: it isn't visited beyond that request, and the result is "not allowed".
- A website shows almost no content without running its scripts: the result is "needs a browser", not "not found".
- A candidate address leads to a parked domain, business directory or social network: it is never verified.
- Several companies in a group share one website: each company is checked against the rules on its own, so it can be the verified website of one and the group website of another.
- A candidate address points to a private or local network, directly or through a redirect: it is never visited.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: The system MUST import every company of all legal forms registered in a canton the maintainer names, from the official Swiss commercial register.
- **FR-002**: The system MUST mark companies in liquidation and not check them, as described in Stories 1 and 3.
- **FR-003**: The system MUST identify a company by its register ID, so that importing it again never creates a duplicate.
- **FR-004**: The system MUST look for company websites using only free methods and MUST NOT make any paid request.
- **FR-005**: The system MUST decide whose website it is from its home, legal notice and contact pages, and store the page and rule that decided it. It is the company's verified website when it shows the company's UID, or its name and address together and no UID at all. It is its group website when it shows the name and address together, but only other companies' UIDs. Otherwise it is unverified. Name and address are together when one page shows the legal name with the postcode, the legal name with the street and house number, or the name without its legal form with the street, house number and postcode.
- **FR-006**: The system MUST keep verified, group and unverified websites apart, and never look for career pages on unverified ones.
- **FR-007**: The system MUST find career pages linked from verified and group websites in German, French, Italian and English, including on other domains.
- **FR-008**: The system MUST recognise at least these recruitment platforms: Refline, Umantis, SuccessFactors, Workday, softgarden, Teamtailor, Personio, SmartRecruiters, Greenhouse and Lever.
- **FR-009**: The system MUST store the outcome of every check with its date and, when it failed, the reason. A failed check MUST NOT replace the result of a completed one.
- **FR-010**: The system MUST identify itself as an automated visitor, respect websites' crawling rules, visit a website at most once per second, visit at most 10 pages per company and give up on a page after 10 seconds, redirects included and the pauses between requests not counted.
- **FR-011**: The system MUST resume interrupted runs, retry failed checks on the next run and recheck everything on request, as described in Story 4.
- **FR-012**: Users MUST be able to see a coverage summary per canton, as described in Story 3.
- **FR-013**: Summaries MUST name the commercial register as the source of the company data.
- **FR-014**: The system MUST NOT store page contents, or contact details or names of people found on websites. Stored addresses MUST NOT contain login details or email addresses.
- **FR-015**: The system MUST show progress during a run: companies done, companies left and failures.

### Key Entities

- **Company**: A legal entity in the commercial register, identified by its register ID, with UID, legal name, legal form, address, municipality, canton, purpose, whether it is in liquidation and whether it is still registered.
- **Website result**: The outcome of looking for a company's website: address, outcome (verified, group website, unverified, not found, not allowed, needs a browser, failed), evidence, reason and date, plus the date and reason of a later failed recheck.
- **Career page result**: The outcome of looking for a career page on a verified or group website: address, outcome, recruitment platform, reason and date, plus the date and reason of a later failed recheck.
- **Run**: One execution for a canton, with its start, end, progress and status.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: 100% of the companies the register lists for the canton are in the results, each exactly once.
- **SC-002**: In a hand-checked random sample of 100 verified websites, at least 95 belong to the company.
- **SC-003**: In a hand-checked random sample of 100 stored career pages, at least 90 are the employer's career page.
- **SC-004**: A canton with 7,000 companies is processed within 24 hours, without anyone attending to it.
- **SC-005**: Processing a canton costs nothing in fees for external services.
- **SC-006**: From the summary alone, the team can state what share of the canton's companies has a verified website, a group website and a career page.

## Assumptions

- The users are members of the team who run commands in the dev environment. There are no accounts, permissions or hosting.
- The canton is chosen per run. The first real run is Schaffhausen, with about 6,700 registered companies on 2026-12-24: small enough to process in a day and large enough to be informative.
- A company belongs to the canton of its registered seat. Branches elsewhere aren't covered separately.
- The register doesn't include employers that aren't required to register, such as many public bodies, associations and small sole proprietorships. They are missing from the results.
- The register doesn't say whether a company has employees, so the results include companies that will never hire, such as holding companies.
- There is no target for the share of websites found, because free methods haven't been measured on this data. The first run provides that number.
- Company names in the register can contain people's names, as with sole proprietorships. Results stay in the team's own environment, and none are committed to the public repository.
- Out of scope: a website or public search, exporting or filtering the results, extracting or monitoring job openings, scheduled runs, industry and company size, paid lookups, running websites' scripts in a browser and integration with First 2 Apply.
