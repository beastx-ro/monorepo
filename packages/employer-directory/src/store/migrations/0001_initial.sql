CREATE TABLE IF NOT EXISTS schema_migrations (
  version text PRIMARY KEY,
  applied_at timestamptz NOT NULL
);

CREATE TABLE companies (
  register_id text PRIMARY KEY,
  uid text,
  legal_name text NOT NULL,
  legal_form_code text NOT NULL,
  legal_form_name text NOT NULL,
  street text,
  postcode text,
  locality text,
  municipality_id text NOT NULL,
  municipality_name text NOT NULL,
  canton text NOT NULL,
  purpose text,
  in_liquidation boolean NOT NULL DEFAULT false,
  registered boolean NOT NULL DEFAULT true,
  first_imported_at timestamptz NOT NULL,
  last_imported_at timestamptz NOT NULL,
  website_due boolean NOT NULL DEFAULT false,
  career_due boolean NOT NULL DEFAULT false
);

CREATE INDEX companies_canton_registered ON companies (canton, registered);
CREATE INDEX companies_canton_municipality ON companies (canton, municipality_name);

CREATE TABLE website_results (
  register_id text PRIMARY KEY REFERENCES companies (register_id),
  outcome text NOT NULL CHECK (
    outcome IN ('verified', 'group', 'unverified', 'not-found', 'not-allowed', 'needs-browser', 'failed')
  ),
  address text,
  candidate_source text CHECK (candidate_source IN ('wikidata', 'guess')),
  evidence_page text,
  evidence_rule text CHECK (
    evidence_rule IN (
      'uid',
      'name-and-postcode',
      'name-and-postcode-other-uid',
      'name-and-street',
      'name-and-street-other-uid'
    )
  ),
  reason text,
  checked_at timestamptz NOT NULL,
  failed_at timestamptz,
  failed_reason text CHECK (
    failed_reason IN ('timeout', 'connection-error', 'server-error', 'rate-limited', 'too-large', 'robots-unavailable')
  ),
  CONSTRAINT website_results_evidence CHECK (
    CASE
      WHEN outcome IN ('verified', 'group') THEN evidence_page IS NOT NULL AND evidence_rule IS NOT NULL
      ELSE evidence_page IS NULL AND evidence_rule IS NULL
    END
  )
);

CREATE TABLE career_results (
  register_id text PRIMARY KEY REFERENCES companies (register_id),
  outcome text NOT NULL CHECK (
    outcome IN ('found', 'not-found', 'not-allowed', 'needs-browser', 'failed')
  ),
  address text,
  platform text CHECK (
    platform IN ('refline', 'umantis', 'successfactors', 'workday', 'softgarden', 'teamtailor', 'personio',
      'smartrecruiters', 'greenhouse', 'lever', 'not-recognised')
  ),
  reason text,
  checked_at timestamptz NOT NULL,
  failed_at timestamptz,
  failed_reason text CHECK (
    failed_reason IN ('timeout', 'connection-error', 'server-error', 'rate-limited', 'too-large', 'robots-unavailable')
  )
);

CREATE TABLE runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  canton text NOT NULL,
  full_recheck boolean NOT NULL DEFAULT false,
  status text NOT NULL CHECK (status IN ('running', 'completed', 'interrupted', 'failed')),
  started_at timestamptz NOT NULL,
  ended_at timestamptz,
  register_imported_at timestamptz,
  companies_to_check integer NOT NULL DEFAULT 0,
  companies_done integer NOT NULL DEFAULT 0,
  companies_failed integer NOT NULL DEFAULT 0,
  reason text
);

CREATE INDEX runs_canton ON runs (canton, id);
