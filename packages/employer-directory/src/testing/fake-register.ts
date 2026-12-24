import type {
  RegisterCompany,
  RegisterError,
  RegisterSource,
  WebsiteDirectory,
  WebsiteDirectoryError,
} from '../index.ts';

export function fakeRegister(companies: RegisterCompany[]) {
  const state = {
    companies,
    error: undefined as RegisterError | undefined,
    calls: 0,
  };
  const source: RegisterSource = {
    async listCompanies(canton, signal) {
      signal?.throwIfAborted();
      state.calls++;
      if (state.error) throw state.error;
      return state.companies
        .filter((company) => company.canton === canton)
        .map((company) => ({ ...company }));
    },
  };
  return { state, source };
}

export function fakeWebsiteDirectory(
  websites: ReadonlyMap<string, readonly string[]>,
) {
  const state = {
    websites,
    error: undefined as WebsiteDirectoryError | undefined,
    calls: 0,
  };
  const source: WebsiteDirectory = {
    async websitesByUid(signal) {
      signal?.throwIfAborted();
      state.calls++;
      if (state.error) throw state.error;
      return state.websites;
    },
  };
  return { state, source };
}
