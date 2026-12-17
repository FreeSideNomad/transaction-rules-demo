import { AccountHttpError, type AccountApi, type Diagnostic } from '../account-api';

// Every method of AccountApi, so a method added to the interface fails type checking here until it is listed.
const methods: Record<keyof AccountApi, true> = {
  describeType: true, validateExpression: true, expressionVocabulary: true, publishType: true, listTypes: true, getType: true,
  listCalendars: true, getCalendar: true, publishCalendar: true, listHolidaySets: true, getHolidaySet: true,
  previewOpening: true, previewOpeningForm: true, compareTypes: true, openAccount: true, listAccounts: true, getAccount: true,
  getTerms: true, compareAccounts: true, getChart: true, getPostings: true, previewAction: true, applyAction: true,
  listTours: true, getTour: true, openTourAccount: true, deleteAccount: true, resetWorkspace: true, exportWorkspace: true,
  importWorkspace: true,
};

/** An AccountApi for component tests: each method not given in `overrides` rejects with "not stubbed: <name>". */
export function fakeApi(overrides: Partial<AccountApi> = {}): AccountApi {
  const api = {} as Record<keyof AccountApi, unknown>;
  for (const name of Object.keys(methods) as (keyof AccountApi)[]) {
    api[name] = overrides[name] ?? (() => Promise.reject(new Error('not stubbed: ' + name)));
  }
  return api as AccountApi;
}

/** The error the REST client throws for a problem response, e.g. an engine refusal read from a fixture. */
export function problem(status: number, body: { code: string; detail: string; diagnostics?: Diagnostic[] }): AccountHttpError {
  return new AccountHttpError(status, body.code, body.detail, body.diagnostics);
}
