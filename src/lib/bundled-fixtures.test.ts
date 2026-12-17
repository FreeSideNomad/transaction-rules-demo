import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { AccountApi, CalendarRevision } from '../account-api';
import { asConfiguration, configurationProblem } from './configuration-doc';
import { presentationShapeProblem } from './presentation-shape';
import { assembleDraft } from './studio-assemble';
import { createDraftStore, type Draft } from './studio-drafts';
import { publishDraft } from './studio-publish';

// Every bundled Account Type goes through the client side of Studio as the JSON paste does it: the shape checks,
// the draft store (which upgrades a saved presentation), the assembly with bound calendars and the publish request.
// The server side (publish, open) is engine/src/tests/every_account_type.rs. Bundles are read from engine/src/seed.rs.

type Json = Record<string, unknown>;
const read = (file: string): Json => JSON.parse(readFileSync('engine/fixtures/' + file, 'utf8')) as Json;
const bundles = [...readFileSync('engine/src/seed.rs', 'utf8')
  .matchAll(/bundle!\("([^"]+)", \["([^"]+)"[^\]]*\], "([^"]+)"\)/g)]
  .map(([, configuration, , presentation]) => ({ configuration, presentation }));

test('every bundle is found in the seed list', () => {
  expect(bundles.length).toBeGreaterThanOrEqual(21);
});

for (const bundle of bundles) {
  test(`${bundle.configuration} is accepted, assembled and published as a new lineage by the Studio client code`, async () => {
    const { calendars = [], ...rest } = read(bundle.configuration) as Json & { calendars?: Json[] };
    const presentation = read(bundle.presentation) as Json & { account_type: Json };
    const name = 'ui_' + String(rest.name);
    const label = String(presentation.account_type.label) + ' (UI)';
    // What the JSON editors apply.
    const configuration = { ...rest, name };
    const renamed = { ...presentation, account_type: { ...presentation.account_type, label } };
    expect(configurationProblem(configuration)).toBeUndefined();
    expect(presentationShapeProblem(renamed)).toBeUndefined();

    // A draft is stored and read back, which upgrades its presentation.
    const storage = new Map<string, string>();
    const backing = { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v) };
    const bindings = calendars.map(c => ({ name: String(c.name), revision: 'rev-' + String(c.name) }));
    createDraftStore(backing).save({ id: 'd', origin: 'new', configuration: asConfiguration(configuration), presentation: renamed,
      bindings, calendar_edits: {} } as unknown as Draft);
    const draft = createDraftStore(backing).get('d')!;
    expect(draft.bindings).toEqual(bindings);
    expect((draft.presentation as Json & { account_type: Json }).account_type.label).toBe(label);

    const revisions = Object.fromEntries(calendars.map(c => ['rev-' + String(c.name), { calendar: c } as unknown as CalendarRevision]));
    const assembled = assembleDraft(draft, revisions)!;
    expect(assembled.name).toBe(name);
    expect((assembled.calendars as Json[] | undefined ?? []).map(c => c.name)).toEqual(calendars.map(c => c.name));

    let sent: { configuration: Json; publication: { presentation?: Json; calendars?: string[] } } | undefined;
    const api = { publishType: (c: Json, p: object) => { sent = { configuration: c, publication: p }; return Promise.resolve({ product_revision: 'new' }); } } as unknown as AccountApi;
    const outcome = await publishDraft(api, draft, revisions, 'Created by the every-type test');
    expect(outcome).toEqual({ kind: 'published', revision: 'new' });
    expect(sent!.configuration.name).toBe(name);
    expect((sent!.publication.presentation as Json & { account_type: Json }).account_type.label).toBe(label);
    expect(sent!.publication.calendars ?? []).toEqual(bindings.map(b => b.revision));
  });
}
