import type { CantonCode } from '../cantons.ts';
import { RegisterError } from '../register/register.ts';
import { WebsiteDirectoryError } from '../wikidata/wikidata.ts';
import type { RegisterCompany } from '../register/register.ts';
import type { Dependencies } from '../cli/dependencies.ts';
import { isAbort } from '../web/crawl-stop.ts';

export type Stopped = { stopped: string };

/**
 * Reads the register's list of the canton and Wikidata's websites. Both are read before anything is stored, so a
 * failure changes nothing. Resolves to the reason when the run must stop.
 */
export async function readSources(
  deps: Pick<Dependencies, 'register' | 'websiteDirectory' | 'signal'>,
  canton: CantonCode,
): Promise<
  | {
      companies: RegisterCompany[];
      websites: ReadonlyMap<string, readonly string[]>;
    }
  | Stopped
> {
  try {
    const companies = await deps.register.listCompanies(canton, deps.signal);
    const websites = await deps.websiteDirectory.websitesByUid(deps.signal);
    return { companies, websites };
  } catch (error) {
    if (isAbort(error)) throw error;
    if (error instanceof RegisterError)
      return {
        stopped:
          error.kind === 'incomplete' && error.received !== undefined
            ? `register list incomplete (${error.received} of ${error.expected} companies)`
            : `register ${error.kind === 'incomplete' ? 'list incomplete' : 'unreachable'} (${error.message})`,
      };
    if (error instanceof WebsiteDirectoryError)
      return { stopped: `Wikidata unreachable (${error.message})` };
    throw error;
  }
}
