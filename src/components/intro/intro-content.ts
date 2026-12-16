import type { ConceptId } from '../../lib/intro';

export type Concept = {
  id: ConceptId; number: string; name: string; color: string; ink: string;
  headline: string; body: string; points: string[];
  panelTitle: string; rows: { what: string; note: string }[];
  /** ISO dates the rows repeat from the concept's tour document; a unit test checks them. */
  sources: string[];
};

export const hook = {
  badge: 'Not a mock-up: every figure is real',
  lines: ['Post yesterday.', 'Forecast tomorrow.', 'Launch products without code.'] as [string, string, string],
  body: 'transaction-rules is a ledger engine for savings, mortgages, cards and loans. It stays right to the cent when history changes, and it can tell you what happens next.',
};

const ink = '#0E2A3B';

export const concepts: Concept[] = [
  {
    id: 'backdating', number: '01', name: 'Backdating', color: '#2EE6B0', ink,
    headline: 'Money that arrives late still lands on the right day.',
    body: 'A payment file arrives six weeks late, after month-end has paid the interest. Post it with its true value date.',
    points: [
      'Interest and fees re-accrue from the value date.',
      'Closed days keep their postings, so statements already sent stay true.',
      'Every difference is a dated adjustment you can trace.',
    ],
    panelTitle: 'What the ledger shows',
    rows: [
      { what: 'Deposit', note: 'value 18 Nov · posted 31 Dec' },
      { what: 'Interest adjustments', note: 'one per affected day' },
      { what: 'Month-end interest', note: 'adjusted, not rewritten' },
      { what: 'Closed postings', note: 'unchanged' },
    ],
    sources: ['2026-11-18'],
  },
  {
    id: 'forecasting', number: '02', name: 'Forecasting', color: '#8FD3FF', ink,
    headline: 'Every live account knows its future.',
    body: 'A customer asks “what if?” Answer while they wait: the account projects itself forward from today.',
    points: [
      'Fix a payment, take a payment holiday or extend the term.',
      'The engine re-solves what is left; paid instalments never move.',
      'Business-day calendars move due dates the way your bank does.',
    ],
    panelTitle: 'What the schedule shows',
    rows: [
      { what: 'Fixed payment', note: '15 Mar 2027' },
      { what: 'Payment holiday', note: '15 Jun 2027' },
      { what: 'Due on a Saturday', note: 'moves to Mon 17 May' },
      { what: 'Remaining instalments', note: 're-solved' },
    ],
    sources: ['2027-03-15', '2027-06-15', '2027-05-17'],
  },
  {
    id: 'rules', number: '03', name: 'Account rules', color: '#FFE27A', ink,
    headline: 'Make an exception without a new product.',
    body: 'Goodwill waivers, negotiated rates, a fee holiday: give one account its own dated terms.',
    points: [
      'A rule applies for its effective period, then ends on its own.',
      'Compare the account with its untouched twin, side by side.',
      'Payments follow the product’s waterfall, posting by posting.',
    ],
    panelTitle: 'What the account shows',
    rows: [
      { what: 'Late fee', note: 'waived 31 Dec – 1 Feb' },
      { what: 'Twin account', note: 'charged as usual' },
      { what: 'Payment', note: 'interest → fees → purchases' },
    ],
    sources: ['2026-12-31', '2027-02-01'],
  },
  {
    id: 'products', number: '04', name: 'Products as data', color: '#FF7A59', ink: '#2A0E05',
    headline: 'Launch a product without a release.',
    body: 'Savings, mortgages, cards and loans are Account Types: positions, rates, schedules and rules, described as configuration.',
    points: [
      'Build one in Product Studio and open an account on it straight away.',
      'Revisions are versioned; existing accounts keep the terms they opened with.',
      'Every product in this demo, from checking to treasury sweep, is configuration.',
    ],
    panelTitle: 'What an Account Type holds',
    rows: [
      { what: 'Positions', note: 'balance, accrued interest' },
      { what: 'Rates', note: 'tiered, effective-dated' },
      { what: 'Schedules', note: 'on a business-day calendar' },
      { what: 'Revision 2', note: 'published' },
    ],
    sources: [],
  },
];

export const finale = {
  headline: 'Don’t take our word for it.',
  body: 'Pick a guided tour. It opens its own account, and you watch the engine do the work.',
  hood: 'a high-performance Rust core with exact decimal arithmetic. The full engine is embedded in this page as WebAssembly and keeps its books in SQLite on your device. There is no server; nothing is simulated.',
  explore: 'Explore on my own',
  toursMissing: 'Tours are on the Accounts page.',
};

export const studioCard = {
  title: 'Build a product in Product Studio',
  summary: 'Design a savings product or a term loan, publish it, open an account.',
};

export const MUSIC_CREDIT = 'Music: “Easy Lemon” Kevin MacLeod (incompetech.com), CC BY 4.0, shortened';

export const sceneHeadlines = [hook.lines.join(' '), ...concepts.map(concept => concept.headline), finale.headline];
