import type { AccountApi, PublishedAccountType } from '../account-api';
import { byLineage, fixture, pending, same, type Routes } from './fake-api';
import { revisions, studioApi } from './studio-api';
import tieredSavings from './fixtures/account-type-tiered-savings-v2.json';
import fixedMortgage from './fixtures/account-type-fixed-mortgage-v1.json';
import creditCard from './fixtures/account-type-credit-card-v1.json';
import balloonMortgage from './fixtures/account-type-balloon-mortgage-v1.json';
import describeTieredSavings from './fixtures/describe-tiered-savings-v2.json';
import describeFixedMortgage from './fixtures/describe-fixed-mortgage-v1.json';
import describeCreditCard from './fixtures/describe-credit-card-v1.json';
import describeBalloonMortgage from './fixtures/describe-balloon-mortgage-v1.json';
import vocabularyTieredSavings from './fixtures/vocabulary-tiered-savings-v2.json';
import vocabularyFixedMortgage from './fixtures/vocabulary-fixed-mortgage-v1.json';

/** Every seeded revision a Studio test may open, as the engine answers them (see ui_fixtures.rs). */
export const seeded = {
  'tiered-savings-v2': { revision: tieredSavings, describe: describeTieredSavings, vocabulary: vocabularyTieredSavings },
  'fixed-mortgage-v1': { revision: fixedMortgage, describe: describeFixedMortgage, vocabulary: vocabularyFixedMortgage },
  'credit-card-v1': { revision: creditCard, describe: describeCreditCard, vocabulary: undefined },
  'balloon-mortgage-v1': { revision: balloonMortgage, describe: describeBalloonMortgage, vocabulary: undefined },
} as const;
export type Seeded = keyof typeof seeded;

type Validation = { configuration: object; presentation?: object };
/** The engine's answer to an edited draft of a seeded type: `answer` is made from exactly this configuration and presentation (each as stored where omitted). */
export interface DescribedEdit { of: Seeded; configuration?: object; presentation?: object; answer: unknown }
/** The engine's answer to a sample account opened from `body` (the comparison request), a fixture made from exactly that body. */
export interface SampleAnswer { body: object; answer: unknown }

const keyOf = (body: Validation): Seeded | undefined =>
  (Object.keys(seeded) as Seeded[]).find(key => (seeded[key].revision.configuration as { name: string }).name === (body.configuration as { name?: string }).name);

/**
 * The Studio over the seeded revisions, for a test that edits a draft. A seeded configuration and presentation are
 * answered as the engine answered them; an edit listed in `edits` gets the engine's answer to exactly that request;
 * any other edited request is never answered (so a draft the test did not account for stays "checking" and the
 * component's request cannot drift from a fixture unnoticed: what the test expects of it then fails).
 */
export function studioWith({ edits = [], samples = [], routes = {} }: { edits?: DescribedEdit[]; samples?: SampleAnswer[]; routes?: Routes } = {}): AccountApi {
  return studioApi({
    'GET /account-type-revisions': byLineage(Object.values(seeded).map(({ revision }) => fixture<PublishedAccountType>(revision))),
    'GET /account-type-revisions/{revision}': ({ params }) => {
      const found = (seeded as Record<string, { revision: unknown }>)[params.revision]?.revision ?? (revisions as Record<string, unknown>)[params.revision];
      if (!found) throw new Error(`no fixture for revision ${params.revision}`);
      return fixture<PublishedAccountType>(found);
    },
    'POST /account-type-validations': ({ body }: { body: Validation }) => {
      const key = keyOf(body);
      if (!key) throw new Error(`no engine fixture for the validation of ${(body.configuration as { name?: string }).name}`);
      const { revision, describe } = seeded[key];
      if (same(body.configuration, revision.configuration) && (body.presentation === undefined || same(body.presentation, revision.presentation))) return fixture(describe);
      const edit = edits.find(e => e.of === key && same(body.configuration, e.configuration ?? revision.configuration) && same(body.presentation, e.presentation ?? revision.presentation));
      return edit ? fixture(edit.answer) : pending();
    },
    'POST /expression-vocabularies': ({ body }: { body: { configuration: object } }) => {
      const key = keyOf(body);
      const found = key && seeded[key].vocabulary;
      return key && found && same(body.configuration, seeded[key].revision.configuration) ? fixture(found) : pending();
    },
    'POST /account-type-comparisons': ({ body }) => {
      const found = samples.find(sample => same(body, sample.body));
      return found ? fixture(found.answer) : pending();
    },
    ...routes,
  } as Routes);
}
