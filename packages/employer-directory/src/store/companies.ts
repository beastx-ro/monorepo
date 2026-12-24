import type pg from 'pg';
import type { CantonCode } from '../cantons.ts';
import { isInLiquidation } from '../register/register.ts';
import type { RegisterCompany } from '../register/register.ts';
import { poolOf } from './store.ts';
import type { Store } from './store.ts';

export interface ImportCounts {
  total: number;
  added: number;
  changed: number;
  removed: number;
  inLiquidation: number;
}

interface StoredCompany {
  register_id: string;
  uid: string | null;
  legal_name: string;
  legal_form_code: string;
  legal_form_name: string;
  street: string | null;
  postcode: string | null;
  locality: string | null;
  municipality_id: string;
  municipality_name: string;
  canton: string;
  purpose: string | null;
  in_liquidation: boolean;
  registered: boolean;
}

const CHUNK = 500;

function differs(stored: StoredCompany, listed: RegisterCompany): boolean {
  return (
    stored.uid !== listed.uid ||
    stored.legal_name !== listed.legalName ||
    stored.legal_form_code !== listed.legalFormCode ||
    stored.legal_form_name !== listed.legalFormName ||
    stored.street !== listed.street ||
    stored.postcode !== listed.postcode ||
    stored.locality !== listed.locality ||
    stored.municipality_id !== listed.municipalityId ||
    stored.municipality_name !== listed.municipalityName ||
    stored.canton !== listed.canton ||
    stored.purpose !== listed.purpose
  );
}

/**
 * Stores the register's list in one transaction (data-model.md, "Import"): inserts and updates the listed companies,
 * marks the companies of the canton that weren't listed as no longer registered, and sets which websites are due.
 */
export async function importCompanies(
  store: Store,
  canton: CantonCode,
  listed: readonly RegisterCompany[],
  now: Date,
  fullRecheck: boolean,
): Promise<ImportCounts> {
  const client = await poolOf(store).connect();
  try {
    await client.query('BEGIN');
    const counts = await importWith(client, canton, listed, now, fullRecheck);
    await client.query('COMMIT');
    return counts;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function importWith(
  client: pg.PoolClient,
  canton: CantonCode,
  listed: readonly RegisterCompany[],
  now: Date,
  fullRecheck: boolean,
): Promise<ImportCounts> {
  const ids = listed.map((company) => company.registerId);
  const { rows } = await client.query<StoredCompany>(
    `SELECT register_id, uid, legal_name, legal_form_code, legal_form_name, street, postcode, locality,
            municipality_id, municipality_name, canton, purpose, in_liquidation, registered
       FROM companies WHERE register_id = ANY($1::text[])`,
    [ids],
  );
  const stored = new Map(rows.map((row) => [row.register_id, row]));

  const counts: ImportCounts = {
    total: listed.length,
    added: 0,
    changed: 0,
    removed: 0,
    inLiquidation: 0,
  };
  const prepared = listed.map((company) => {
    const liquidation = isInLiquidation(company.legalName);
    const before = stored.get(company.registerId);
    let due = false;
    if (liquidation) counts.inLiquidation++;
    if (!before) {
      counts.added++;
      due = !liquidation;
    } else {
      if (differs(before, company)) counts.changed++;
      due =
        !liquidation &&
        (before.legal_name !== company.legalName ||
          before.street !== company.street ||
          before.postcode !== company.postcode ||
          before.in_liquidation ||
          !before.registered);
    }
    return { company, liquidation, due };
  });

  for (let start = 0; start < prepared.length; start += CHUNK) {
    const chunk = prepared.slice(start, start + CHUNK);
    const column = <T>(pick: (item: (typeof chunk)[number]) => T) =>
      chunk.map(pick);
    await client.query(
      `INSERT INTO companies (register_id, uid, legal_name, legal_form_code, legal_form_name, street, postcode,
          locality, municipality_id, municipality_name, canton, purpose, in_liquidation, registered,
          first_imported_at, last_imported_at, website_due)
       SELECT u.register_id, u.uid, u.legal_name, u.legal_form_code, u.legal_form_name, u.street, u.postcode,
          u.locality, u.municipality_id, u.municipality_name, u.canton, u.purpose, u.in_liquidation, true,
          $14::timestamptz, $14::timestamptz, u.due
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[],
          $9::text[], $10::text[], $11::text[], $12::text[], $13::boolean[], $15::boolean[])
          AS u(register_id, uid, legal_name, legal_form_code, legal_form_name, street, postcode, locality,
          municipality_id, municipality_name, canton, purpose, in_liquidation, due)
       ON CONFLICT (register_id) DO UPDATE SET
          uid = EXCLUDED.uid, legal_name = EXCLUDED.legal_name, legal_form_code = EXCLUDED.legal_form_code,
          legal_form_name = EXCLUDED.legal_form_name, street = EXCLUDED.street, postcode = EXCLUDED.postcode,
          locality = EXCLUDED.locality, municipality_id = EXCLUDED.municipality_id,
          municipality_name = EXCLUDED.municipality_name, canton = EXCLUDED.canton, purpose = EXCLUDED.purpose,
          in_liquidation = EXCLUDED.in_liquidation, registered = true,
          last_imported_at = EXCLUDED.last_imported_at,
          website_due = companies.website_due OR EXCLUDED.website_due`,
      [
        column(({ company }) => company.registerId),
        column(({ company }) => company.uid),
        column(({ company }) => company.legalName),
        column(({ company }) => company.legalFormCode),
        column(({ company }) => company.legalFormName),
        column(({ company }) => company.street),
        column(({ company }) => company.postcode),
        column(({ company }) => company.locality),
        column(({ company }) => company.municipalityId),
        column(({ company }) => company.municipalityName),
        column(({ company }) => company.canton),
        column(({ company }) => company.purpose),
        column(({ liquidation }) => liquidation),
        now,
        column(({ due }) => due),
      ],
    );
  }

  const removed = await client.query(
    `UPDATE companies SET registered = false
      WHERE canton = $1 AND registered AND register_id <> ALL($2::text[])`,
    [canton, ids],
  );
  counts.removed = removed.rowCount ?? 0;

  if (fullRecheck)
    await client.query(
      `UPDATE companies SET website_due = true
        WHERE canton = $1 AND registered AND NOT in_liquidation`,
      [canton],
    );
  return counts;
}

export interface DueCompany {
  registerId: string;
  uid: string | null;
  legalName: string;
  street: string | null;
  postcode: string | null;
  locality: string | null;
  municipalityName: string;
  websiteDue: boolean;
  careerDue: boolean;
}

/** Registered companies not in liquidation whose website or career page is due, in register ID order. */
export async function dueCompanies(
  store: Store,
  canton: CantonCode,
): Promise<DueCompany[]> {
  const { rows } = await poolOf(store).query(
    `SELECT register_id, uid, legal_name, street, postcode, locality, municipality_name, website_due, career_due
       FROM companies
      WHERE canton = $1 AND registered AND NOT in_liquidation AND (website_due OR career_due)
      ORDER BY length(register_id), register_id`,
    [canton],
  );
  return rows.map((row) => ({
    registerId: row.register_id,
    uid: row.uid,
    legalName: row.legal_name,
    street: row.street,
    postcode: row.postcode,
    locality: row.locality,
    municipalityName: row.municipality_name,
    websiteDue: row.website_due,
    careerDue: row.career_due,
  }));
}
