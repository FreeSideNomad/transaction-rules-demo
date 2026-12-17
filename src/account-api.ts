import type { components } from './api/schema';

type Schemas = components['schemas'];

export type AccountMode = Schemas['AccountMode'];
export type AccountTypeDescriptor = Schemas['AccountTypeDescriptor'];
export type AccountOpening = Schemas['AccountOpening'];
export type AccountTypeValidation = Schemas['AccountTypeValidation'];
export type AccountTypePresentation = Schemas['AccountTypePresentation'];
export type AccountTypeDisplay = Schemas['AccountTypeDisplay'];
export type OpeningForm = Schemas['OpeningForm'];
export type Diagnostic = Schemas['Diagnostic'];
export type ExpressionPlace = Schemas['ExpressionPlace'];
export type ExpressionValidation = Schemas['ExpressionValidation'];
export type ExpressionVocabulary = Schemas['ExpressionVocabulary'];
export type PaletteItem = Schemas['PaletteItem'];
export type WorkspaceDocument = Schemas['WorkspaceDocument'];
export type AccountPosting = Schemas['AccountPosting'];
export type AdjustmentAmounts = Schemas['AdjustmentAmounts'];
export type AccountOperation = Schemas['AccountOperation'];
export type RateTier = Schemas['RateTier'];
export type OverrideRuleKind = Schemas['OverrideRuleKind'];
export type ScheduleDefinition = Schemas['ScheduleDefinition'];
export type AccountOverride = Schemas['AccountOverride'];
export type AccountTerms = Schemas['AccountTerms'];
export type AccountAction = Schemas['AccountAction'];
export type PublishedAccountType = Schemas['PublishedAccountType'];
export type CalendarRevision = Schemas['CalendarRevision'];
export type CalendarBinding = Schemas['CalendarBinding'];
export type HolidaySetSummary = Schemas['HolidaySetSummary'];
export type HolidaySet = Schemas['HolidaySet'];
export type AccountResource = Schemas['AccountResource'];
export type AccountSummaryResource = Schemas['AccountSummaryResource'];
export type AccountDetailResource = Schemas['AccountDetailResource'];
export type PreviewResource = Schemas['PreviewResource'];
export type PostingPage = Schemas['PostingPage'];
export type Comparison = Schemas['Comparison'];
export type AccountComparison = Schemas['AccountComparison'];
export type AccountChart = Schemas['AccountChart'];

export type TourSummary = Schemas['TourSummary'];
export type Tour = Schemas['Tour'];
export type TourStep = Schemas['TourStep'];
export type TourPiece = Schemas['TourPiece'];
export type TourKind = Schemas['TourKind'];

export type AccountView = AccountResource['snapshot'];
export type AccountPreview = PreviewResource['snapshot'];

export class AccountRevisionConflict extends Error {
  constructor() {
    super('This account changed in another tab. Review a fresh preview before applying.');
  }
}

export class LineageConflict extends Error {
  constructor() {
    super('Another revision of this Account Type was published first. Start again from the latest revision.');
  }
}

export type DraftSide = { draft: { configuration: Record<string, unknown>; presentation?: Record<string, unknown> } };
export type ComparisonTarget = string | DraftSide;

export interface TypePublication {
  presentation?: Record<string, unknown>;
  base_revision?: string;
  note?: string;
  calendars?: string[];
}

export class AccountHttpError extends Error {
  constructor(
    readonly status: number, readonly code: string, message: string, readonly diagnostics: Diagnostic[] = [],
  ) {
    super(message);
  }
}

export interface AccountApi {
  describeType(
    configuration: Record<string, unknown>, presentation?: Record<string, unknown>,
  ): Promise<AccountTypeValidation>;
  validateExpression(
    configuration: Record<string, unknown>, expression: string, place: ExpressionPlace,
  ): Promise<ExpressionValidation>;
  expressionVocabulary(configuration: Record<string, unknown>): Promise<ExpressionVocabulary>;
  publishType(configuration: Record<string, unknown>, publication?: TypePublication): Promise<PublishedAccountType>;
  listTypes(lineage?: string): Promise<PublishedAccountType[]>;
  getType(revision: string): Promise<PublishedAccountType>;
  listCalendars(lineage?: string): Promise<CalendarRevision[]>;
  getCalendar(revision: string): Promise<CalendarRevision>;
  publishCalendar(calendar: Record<string, unknown>, base_revision?: string): Promise<CalendarRevision>;
  listHolidaySets(): Promise<HolidaySetSummary[]>;
  getHolidaySet(id: string, through?: number): Promise<HolidaySet>;
  previewOpening(revision: string, inputs: AccountOpening): Promise<PreviewResource>;
  previewOpeningForm(revision: string, form: OpeningForm): Promise<PreviewResource>;
  compareTypes(left: ComparisonTarget, right: ComparisonTarget, form: OpeningForm, through?: string): Promise<Comparison>;
  openAccount(label: string, previewId: string): Promise<AccountResource>;
  listAccounts(): Promise<AccountSummaryResource[]>;
  getAccount(id: string): Promise<AccountDetailResource>;
  getTerms(id: string, date: string): Promise<AccountTerms>;
  compareAccounts(id: string, other: string): Promise<AccountComparison>;
  /** Flows and balances from opening; a forecast on a copy supplies the future. */
  getChart(id: string): Promise<AccountChart>;
  getPostings(id: string, offset: number, limit: number): Promise<PostingPage>;
  previewAction(id: string, revision: number, action: AccountAction): Promise<PreviewResource>;
  applyAction(id: string, revision: number, previewId: string): Promise<AccountResource>;
  listTours(): Promise<TourSummary[]>;
  getTour(id: string): Promise<Tour>;
  /** Opens a fresh account from the tour's seed. */
  openTourAccount(id: string): Promise<AccountResource>;
  /** Deletes an account at its current revision. */
  deleteAccount(id: string, revision: number): Promise<void>;
  /** Deletes all data and restores the bundled demo accounts. */
  resetWorkspace(): Promise<void>;
  /** Every persistent table as one document, stamped with the export time. */
  exportWorkspace(): Promise<WorkspaceDocument>;
  /** Replaces the whole workspace with an exported document, or fails and changes nothing. */
  importWorkspace(document: unknown): Promise<void>;
}
