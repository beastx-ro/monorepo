import type { CantonCode } from '../cantons.ts';

export interface RegisterCompany {
  registerId: string; // EHRAID
  uid: string | null; // 'CHE242294601'
  legalName: string;
  legalFormCode: string; // eCH-0097, '0107'
  legalFormName: string;
  street: string | null;
  postcode: string | null;
  locality: string | null;
  municipalityId: string; // BFS number
  municipalityName: string;
  canton: CantonCode;
  purpose: string | null;
}

export interface RegisterSource {
  /** Every company whose seat is in the canton. Throws RegisterError rather than returning a partial list. */
  listCompanies(
    canton: CantonCode,
    signal?: AbortSignal,
  ): Promise<RegisterCompany[]>;
}

export class RegisterError extends Error {
  readonly kind: 'unreachable' | 'incomplete';
  readonly expected?: number; // for 'incomplete'
  readonly received?: number;
  constructor(
    kind: RegisterError['kind'],
    message: string,
    counts?: { expected: number; received: number },
  ) {
    super(message);
    this.name = 'RegisterError';
    this.kind = kind;
    if (counts) {
      this.expected = counts.expected;
      this.received = counts.received;
    }
  }
}

/** Legal name contains "in Liquidation", "en liquidation" or "in liquidazione", case-insensitive. */
export function isInLiquidation(legalName: string): boolean {
  return /\b(?:in liquidation|en liquidation|in liquidazione)\b/i.test(
    legalName,
  );
}
