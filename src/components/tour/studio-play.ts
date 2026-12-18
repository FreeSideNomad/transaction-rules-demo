import type { TourStep } from '../../account-api';
import { featuredPlan, pieceHeld, type Piece } from '../../lib/studio-pieces';
import { onDraft, onRevision } from '../../lib/tour';
import { draftStore } from '../studio/drafts-context';
import { studioDrivers } from '../studio/tour-drivers';
import { aborted, click, find, isAbort, moveTo, typeInto, until, whileHere } from './tour-driver';

export type PlayOptions = { draftId: string; reducedMotion?: boolean; signal?: AbortSignal };
type Ctx = { still: boolean; signal?: AbortSignal; draftId?: string };
type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** Stops a play whose signal was aborted, before a step that does not take the signal (a Studio driver). */
const live = (x: Ctx) => { if (x.signal?.aborted) throw aborted(); };

export const LEFT_DRAFT = "This step plays on the tour's draft, and the Studio is showing another page. Press Next to go back to the draft.";

/** A signal that aborts with `signal`, or as soon as the Studio leaves the draft. `left()` says which happened. */
function onTheDraft(draftId: string, signal: AbortSignal | undefined) {
  const controller = new AbortController();
  let left = !onDraft(location.hash, draftId);
  const check = () => { if (!onDraft(location.hash, draftId)) { left = true; controller.abort(); } };
  const forward = () => controller.abort();
  if (left || signal?.aborted) controller.abort();
  addEventListener('hashchange', check);
  signal?.addEventListener('abort', forward, { once: true });
  return {
    signal: controller.signal,
    /** Throws the visitor-facing failure when the play stopped because the Studio left the draft. */
    rethrow(failure: unknown): never { throw left && !signal?.aborted ? new Error(LEFT_DRAFT) : failure; },
    check() { if (left || !onDraft(location.hash, draftId)) throw new Error(LEFT_DRAFT); },
    stop() { removeEventListener('hashchange', check); signal?.removeEventListener('abort', forward); },
  };
}

const at = (key: string) => `[data-tour="${CSS.escape(key)}"]`;
const present = (key: string) => document.querySelector(at(key)) !== null;
/** Finds an anchored element, of the kind `element` names when given; a failure names the anchor. */
async function anchored(key: string, signal?: AbortSignal, element = ''): Promise<HTMLElement> {
  try { return await find(element + at(key), signal); }
  catch (failure) {
    if (isAbort(failure)) throw failure;
    throw new Error(`The tour could not find ${key} on this screen. Reset the scenario to start again.`);
  }
}

/** Presses a control. A Radix menu trigger opens on pointer down, not on click. */
async function press(key: string, x: Ctx) {
  const target = await anchored(key, x.signal);
  if (target.getAttribute('aria-haspopup') !== 'menu') return click(target, x.still, x.signal);
  await moveTo(target, x.still, x.signal);
  target.focus();
  target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, ctrlKey: false, pointerType: 'mouse' }));
}

/** Presses Enter on a field: a Studio cell, a rename and an expression all commit on Enter. */
function enter(field: Element) {
  for (const type of ['keydown', 'keyup'] as const) {
    field.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
  }
}

/** The field an anchor names: the anchored element itself, or the one input, select or textarea inside it. */
async function fieldAt(key: string, x: Ctx): Promise<Field> {
  const element = await anchored(key, x.signal);
  const field = element.matches('input, select, textarea') ? element : element.querySelector('input, select, textarea');
  if (!field) throw new Error(`The tour found ${key} but no field in it.`);
  return field as Field;
}

/** Types or chooses a value and commits it. */
async function put(key: string, value: string, x: Ctx) {
  const field = await fieldAt(key, x);
  if (field instanceof HTMLInputElement && field.type === 'checkbox') throw new Error(`${key} is a checkbox`);
  if (field.value !== value) await typeInto(field, value, x.still, x.signal);
  if (!(field instanceof HTMLSelectElement)) enter(field);
  field.blur();
}

async function tick(key: string, on: boolean, x: Ctx) {
  const box = await fieldAt(key, x) as HTMLInputElement;
  if (box.checked !== on) await click(box, x.still, x.signal);
}

/** Fills an ExpressionField: "Show as text" first when it shows a builder. */
async function putExpression(key: string, value: string, x: Ctx) {
  const holder = await anchored(key, x.signal);
  const asText = Array.from(holder.querySelectorAll('button')).find(button => button.textContent?.trim() === 'Show as text'
    || button.getAttribute('aria-label') === 'Show as text');
  if (asText) await click(asText, x.still, x.signal);
  await put(key, value, x);
}

/** Renames through an InlineName: its pencil, then its input, then Enter. */
async function rename(key: string, to: string, x: Ctx) {
  const holder = await anchored(key, x.signal);
  const pencil = holder.querySelector('button[aria-label^="Rename "]');
  if (pencil) await click(pencil as HTMLElement, x.still, x.signal);
  const input = await until(() => holder.isConnected && holder.querySelector('input'), x.signal, 'the rename field') as HTMLInputElement;
  await typeInto(input, to, x.still, x.signal);
  enter(input);
}

const rowKeys = (prefix: string) => Array.from(document.querySelectorAll(`[data-tour^="${CSS.escape(prefix)}:"]`))
  .map(element => element.getAttribute('data-tour')!).filter(key => key.split(':').length === 2);

/** Presses `add` and returns the default name of the row it made. */
async function addedRow(add: string | (() => Promise<void>), prefix: string, x: Ctx): Promise<string> {
  const before = new Set(rowKeys(prefix));
  if (typeof add === 'string') await press(add, x); else await add();
  const key = await until(() => rowKeys(prefix).find(k => !before.has(k)), x.signal, 'the new row');
  return key.slice(prefix.length + 1);
}

/** Adds a row and renames it to `name`, unless a row of that name is already there. */
async function addRow(add: string, prefix: string, name: string, x: Ctx) {
  if (present(`${prefix}:${name}`)) return;
  const old = await addedRow(add, prefix, x);
  if (old !== name) await rename(`${prefix}:${old}:name`, name, x);
  await anchored(`${prefix}:${name}`, x.signal);
}

async function closePanel(x: Ctx) {
  if (present('studio:panel:close')) await press('studio:panel:close', x);
}

type Source = Record<string, unknown>;
const PICKER_KIND: Record<string, string> = { field: 'field', fixed: 'fixed', percent: 'percent', opened_on: 'opened_on', date_offset: 'offset' };

/** Sets a SourcePicker whose controls carry `tour` (F4). */
async function putPicker(tour: string, value: Source, x: Ctx) {
  await put(`${tour}:kind`, PICKER_KIND[String(value.source)], x);
  if (value.source === 'field') await put(`${tour}:field`, String(value.field), x);
  if (value.source === 'fixed') await put(`${tour}:value`, String(value.value), x);
  if (value.source === 'percent') await put(`${tour}:field`, String((value.of as Source).field), x);
  if (value.source === 'date_offset') {
    const from = value.from as Source;
    await put(`${tour}:offset-from`, from.source === 'field' ? String(from.field) : '', x);
    for (const unit of ['years', 'months', 'days'] as const) {
      const part = value[unit] as Source | undefined;
      if (part) await put(`${tour}:offset-${unit}`, part.source === 'field' ? 'field:' + String(part.field) : 'constant', x);
    }
  }
}

/** A property or date source row: a plain field or fixed value, else a formula. */
async function putSource(target: string, value: Source, x: Ctx) {
  const row = 'source:' + target;
  if (value.source === 'field') { await put(`${row}:comes-from`, 'field', x); return put(`${row}:field`, String(value.field), x); }
  if (value.source === 'fixed') { await put(`${row}:comes-from`, 'fixed', x); return put(`${row}:value`, String(value.value), x); }
  await put(`${row}:comes-from`, 'formula', x);
  return putPicker(`${row}:formula`, value, x);
}

/** The current value of the field an anchor names. */
const valueAt = (key: string) => {
  const element = document.querySelector(at(key));
  const field = element?.matches('input, select, textarea') ? element : element?.querySelector('input, select, textarea');
  return (field as Field | null | undefined)?.value;
};

const actionHeld = (piece: Extract<Piece, { kind: 'action' }>, row: string) =>
  valueAt(`screen-action:${row}:kind`) === piece.action && valueAt(`screen-action:${row}:label`)?.trim() === piece.label;

const SECTION_OF: Record<Piece['kind'], string> = {
  identity: 'overview', position: 'overview', property: 'overview', date: 'overview', rate: 'rates', calendar: 'schedules', schedule: 'schedules',
  transaction_type: 'rules', rule: 'rules', trigger: 'rules', constraint: 'instalment', instalment: 'instalment',
  field: 'opening', source: 'opening', opening_transaction: 'opening', opening_step: 'opening',
  overview: 'screen', action: 'screen', schedule_view: 'screen',
};

/** Goes to the Studio section a piece belongs to (a step's own screen already is it). On a wide screen that is
 *  the section list's link. On a narrow one the list is hidden and the section picker stands in for it, so the
 *  pointer goes to the picker and chooses the section there. The list's links stay in the page either way, and
 *  say which section shows. */
async function inSection(piece: Piece, x: Ctx) {
  const section = SECTION_OF[piece.kind];
  const key = 'studio:nav:' + section;
  const link = await anchored(key, x.signal, 'a');
  if (link.getAttribute('aria-current') === 'page') return;
  const picker = document.querySelector<HTMLSelectElement>('select.studio-nav-select');
  if (picker && picker.getClientRects().length > 0) {
    await typeInto(picker, section, x.still, x.signal);
    picker.blur();
  } else await click(link, x.still, x.signal);
  await until(() => document.querySelector('a' + at(key))?.getAttribute('aria-current') === 'page', x.signal, `the ${section} section`);
}

async function playPiece(piece: Piece, x: Ctx) {
  await inSection(piece, x);
  switch (piece.kind) {
    case 'identity': return put('studio:identity:description', piece.description, x);
    case 'position':
      await addRow('studio:positions:add', 'position', piece.name, x);
      await put(`position:${piece.name}:label`, piece.label, x);
      await put(`position:${piece.name}:unit`, piece.unit, x);
      if (piece.replay_minimum !== undefined) await put(`position:${piece.name}:replay-minimum`, piece.replay_minimum, x);
      return;
    case 'property':
      await addRow('studio:properties:add', 'property', piece.name, x);
      await put(`property:${piece.name}:label`, piece.label, x);
      return put(`property:${piece.name}:unit`, piece.unit, x);
    case 'date':
      await addRow('studio:dates:add', 'date', piece.name, x);
      return put(`date:${piece.name}:label`, piece.label, x);
    case 'rate': {
      await addRow('studio:rates:add', 'rate', piece.name, x);
      if (!present(`rate:${piece.name}:date:${piece.effective}`)) { live(x); await studioDrivers.addEffectiveDate(piece.name, piece.effective); }
      for (const [index, tier] of piece.tiers.entries()) {
        const n = index + 1;
        if (!present(`rate:${piece.name}:tier:${n}:to`)) await press(`rate:${piece.name}:add-tier`, x);
        if (n === 1) { live(x); await studioDrivers.setRateTier(piece.name, piece.effective, 1, 'from', tier.from); }
        live(x);
        await studioDrivers.setRateTier(piece.name, piece.effective, n, 'to', tier.to);
        live(x);
        await studioDrivers.setRateTier(piece.name, piece.effective, n, 'rate', tier.rate);
      }
      return;
    }
    case 'calendar':
      if (present(`calendar:${piece.name}`)) return;
      // The published calendars load after the section shows: choosing before the option exists chooses nothing.
      await until(() => Array.from(document.querySelectorAll<HTMLOptionElement>(`${at('studio:add-calendar:choice')} option`))
        .some(option => option.value === piece.name), x.signal, `the calendar ${piece.name}`);
      await put('studio:add-calendar:choice', piece.name, x);
      await press('studio:add-calendar:bind', x);
      await anchored(`calendar:${piece.name}`, x.signal);
      return;
    case 'schedule': {
      const s = `schedule:${piece.name}`;
      await addRow('schedules:add', 'schedule', piece.name, x);
      // A schedule is edited in its details modal; its row only reads.
      await press(`${s}:details`, x);
      await put(`${s}:frequency`, piece.frequency, x);
      await putExpression(`${s}:interval`, piece.interval, x);
      await putExpression(`${s}:start`, piece.start, x);
      await put(`${s}:adjustment`, piece.adjustment, x);
      if (piece.calendar) await tick(`${s}:calendar:${piece.calendar}`, true, x);
      await put(`${s}:end-type`, piece.end_type, x);
      if (piece.end !== undefined) await putExpression(`${s}:end`, piece.end, x);
      return closePanel(x);
    }
    case 'transaction_type': {
      const t = `transaction-type:${piece.name}`;
      await addRow('transaction-types:add', 'transaction-type', piece.name, x);
      await put(`${t}:label`, piece.label, x);
      if (piece.accrual !== undefined) await tick(`${t}:accrual`, piece.accrual, x);
      await press(`${t}:details`, x);
      for (const [index, [op, position]] of piece.rules.entries()) {
        const n = index + 1;
        if (!present(`${t}:rule:${n}:op`)) await press(`${t}:add-rule`, x);
        await put(`${t}:rule:${n}:op`, op, x);
        await put(`${t}:rule:${n}:position`, position, x);
      }
      if (piece.maximum_precision !== undefined) await tick(`${t}:maximum-precision`, piece.maximum_precision, x);
      return closePanel(x);
    }
    case 'rule': case 'trigger': {
      const r = `rule:${piece.name}`;
      if (!present(r)) {
        const old = await addedRow(async () => {
          await press('studio:add-rule', x);
          await press(piece.kind === 'rule' ? 'studio:add-rule:scheduled' : 'studio:add-rule:triggered', x);
        }, 'rule', x);
        if (!present(`rule:${old}:name`)) await press(`rule:${old}`, x);
        if (old !== piece.name) await rename(`rule:${old}:name`, piece.name, x);
      }
      if (!present(`${r}:posts`)) await press(r, x);
      if (piece.kind === 'rule') {
        await put(`${r}:schedule`, piece.schedule, x);
        await put(`${r}:timing`, piece.timing, x);
        await put(`${r}:posts`, piece.transaction_type, x);
      } else {
        await put(`${r}:trigger`, piece.trigger, x);
        await put(`${r}:posts`, piece.generated, x);
      }
      live(x);
      await studioDrivers.setRuleAmount(piece.name, piece.amount);
      return closePanel(x);
    }
    case 'constraint': {
      const c = `constraint:${piece.name}`;
      if (!present(c)) {
        const old = await addedRow('constraints:add', 'constraint', x);
        await put(`constraint:${old}:name`, piece.name, x);
        await anchored(c, x.signal);
      }
      // The rule is edited in the constraint's details modal.
      await press(`${c}:details`, x);
      await putExpression(`${c}:expression`, piece.expression, x);
      await closePanel(x);
      return put(`${c}:reason`, piece.reason, x);
    }
    case 'instalment':
      await tick('studio:instalment:enabled', true, x);
      await put('studio:instalment:schedule', piece.schedule, x);
      await put('studio:instalment:transaction-type', piece.transaction_type, x);
      await put('studio:instalment:position', piece.solve_for_zero_position, x);
      await put('studio:instalment:date', piece.solve_for_date, x);
      return put('studio:instalment:timing', piece.timing, x);
    case 'field': {
      const f = `opening-field:${piece.id}`;
      if (!present(f)) {
        const old = await addedRow('opening-fields:add', 'opening-field', x);
        // The field's details open from its row menu; its id is renamed there.
        await press(`opening-field:${old}:menu`, x);
        await press(`opening-field:${old}:details`, x);
        await rename(`opening-field:${old}:name`, piece.id, x);
        await closePanel(x);
        await anchored(f, x.signal);
      }
      await put(`${f}:label`, piece.label, x);
      await put(`${f}:type`, piece.type, x);
      if (piece.unit !== undefined) await put(`${f}:unit`, piece.unit, x);
      if (piece.required !== undefined) await tick(`${f}:required`, piece.required, x);
      if (piece.min !== undefined) await put(`${f}:min`, piece.min, x);
      if (piece.default !== undefined) await put(`${f}:default`, piece.default, x);
      return;
    }
    case 'source': return putSource(piece.target, piece.value, x);
    case 'opening_transaction':
      await put('studio:opening-transaction', piece.transaction_type, x);
      return putPicker('studio:opening-transaction:amount', piece.amount, x);
    case 'opening_step': {
      // "Add step" makes a step of the kind with its defaults; a piece names only steps whose defaults it wants (F1 checks this).
      // A step of that kind on screen that the saved draft does not hold yet (added by hand a moment ago) is the piece:
      // adding it again would run it twice.
      const kind = String(piece.step.kind);
      const shown = document.querySelectorAll(`[data-tour^="step:"][data-kind="${CSS.escape(kind)}"]`).length;
      const savedCount = () => ((x.draftId ? draftStore.get(x.draftId)?.presentation?.opening?.steps : undefined) as { kind?: unknown }[] | undefined ?? [])
        .filter(step => step.kind === kind).length;
      if (shown > savedCount() && x.draftId) {
        // Let the autosave catch up: the step begun by hand is then the piece.
        await until(() => savedCount() >= shown, x.signal, 'the draft save').catch(failure => { if (isAbort(failure)) throw failure; });
        if (draftStore.get(x.draftId)) return;
      }
      await press('studio:opening-steps:add', x);
      return press(`studio:opening-steps:add:${String(piece.step.kind)}`, x);
    }
    case 'overview': {
      const shown = () => Array.from(document.querySelectorAll('[data-tour^="studio:overview:featured:"][data-tour$=":remove"]'))
        .map(e => e.getAttribute('data-tour')!.split(':')[3]);
      // Right positions in the wrong order are taken out and added again in order: adding appends.
      const plan = featuredPlan(shown(), piece.featured_positions);
      for (const name of plan.remove) await press(`studio:overview:featured:${name}:remove`, x);
      for (const name of plan.add) await put('studio:overview:featured:add', name, x);
      await put('studio:overview:summary-position', piece.summary_position, x);
      if (piece.summary_instalment_label !== undefined) await put('studio:overview:summary-instalment-label', piece.summary_instalment_label, x);
      return;
    }
    case 'action': {
      // A row of this kind already on screen, labelled as the piece or not labelled yet (one the visitor began, or not
      // saved yet), is finished rather than added again.
      const begun = rowKeys('screen-action').map(k => k.split(':')[1]).find(row => row.startsWith('action_') && valueAt(`screen-action:${row}:kind`) === piece.action
        && [piece.label, ''].includes(valueAt(`screen-action:${row}:label`)?.trim() ?? '')
        // A row already aimed at another transaction type is the visitor's own action, not this one begun.
        && (piece.transaction_type === undefined || [piece.transaction_type, '', undefined].includes(valueAt(`screen-action:${row}:transaction-type`))));
      const id = begun ?? await addedRow('screen-actions:add', 'screen-action', x);
      // The first edit writes the engine's default actions out too; a tour's screen shows only the actions it adds.
      for (const row of rowKeys('screen-action').map(k => k.split(':')[1]).filter(r => !r.startsWith('action_'))) {
        await press(`screen-action:${row}:remove`, x);
      }
      await put(`screen-action:${id}:kind`, piece.action, x);
      await put(`screen-action:${id}:label`, piece.label, x);
      if (piece.transaction_type !== undefined) await put(`screen-action:${id}:transaction-type`, piece.transaction_type, x);
      if (!actionHeld(piece, id)) throw new Error(`The tour could not set up the ${piece.label} action.`);
      return;
    }
    case 'schedule_view':
      return put('studio:schedule-view:fixable', String(piece.fixable), x);
  }
}

const reduced = (options: { reducedMotion?: boolean }) =>
  options.reducedMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches;

const heldNow = (pieces: Piece[], draftId: string) => {
  const draft = draftStore.get(draftId);
  return pieces.map(piece => !!draft && pieceHeld(piece, draft));
};

/** Plays a build step's pieces through the Studio controls, skipping pieces the draft already holds,
 *  and resolves once the saved draft holds them all (drafts autosave). */
export async function playPieces(step: TourStep, options: PlayOptions): Promise<void> {
  // Every control the play touches is the draft on screen's: it plays only while that is the tour's draft.
  const guard = onTheDraft(options.draftId, options.signal);
  const x: Ctx = { still: reduced(options), signal: guard.signal, draftId: options.draftId };
  const pieces = (step.build ?? []) as Piece[];
  try {
    guard.check();
    for (const piece of pieces) {
      if (x.signal?.aborted) throw aborted();
      if (heldNow([piece], options.draftId)[0]) continue;
      await playPiece(piece, x);
    }
    await until(() => heldNow(pieces, options.draftId).every(Boolean), x.signal, 'the draft save');
  } catch (failure) {
    guard.rethrow(failure);
  } finally {
    guard.stop();
    document.querySelector('.tour-pointer')?.remove();
  }
}

/** Publishes through the revamp's driver. It resolves only when the publish has finished (the draft is read-only
 *  until then); the provider advances when the revision view shows. The driver publishes the draft on screen,
 *  so it is called only while that is the tour's draft. */
export async function playPublish(step: TourStep, options: { draftId: string }): Promise<void> {
  if (!onDraft(location.hash, options.draftId)) throw new Error(LEFT_DRAFT);
  const note = (step.action as { note?: string } | undefined)?.note;
  await studioDrivers.publish(note);
}

/** Opens the account from the revision view: Open account, the form values, Review opening, Open account, then confirm.
 *  It stops as soon as the page leaves the run's revision and its opening form: the fields it fills are found anywhere
 *  in the page, so another product's opening form must never receive them. */
export async function playOpen(step: TourStep, options: Omit<PlayOptions, 'draftId'> & { revision: string }): Promise<void> {
  const guard = whileHere(hash => onRevision(hash, options.revision), options.signal);
  const x: Ctx = { still: reduced(options), signal: guard.signal };
  try {
    live(x);
    await studioDrivers.openAccount();
    live(x);
    for (const [name, value] of Object.entries(step.values ?? {})) {
      const field = await find(`[name="${CSS.escape(name)}"]`, x.signal) as HTMLInputElement | HTMLSelectElement;
      if (field.value !== value) await typeInto(field, String(value), x.still, x.signal);
    }
    await press('opening:review', x);
    await press('opening:confirm', x);
    live(x);
    await press('dialog:apply', x);
  } catch (failure) {
    guard.rethrow(failure);
  } finally {
    guard.stop();
    document.querySelector('.tour-pointer')?.remove();
  }
}

// A debug hook for the Studio play spec: in e2e and dev builds, or where this browser opts in before the page loads.
if (typeof window !== 'undefined' && (import.meta.env.MODE === 'e2e' || import.meta.env.DEV
  || (typeof localStorage !== 'undefined' && localStorage.getItem('tour.debug') === '1'))) {
  (window as unknown as { __tourPlay: unknown }).__tourPlay = { playPieces, held: heldNow };
}
