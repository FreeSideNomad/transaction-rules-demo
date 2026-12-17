import type { TourStep } from '../../account-api';
import { isPreviewOnly } from '../../lib/tour';

const TIMEOUT = 5000;

/** Visitor-facing names for the elements the tour looks for. */
const names: Record<string, string> = {
  dialog: 'the action dialog', 'dialog:preview': 'the Preview button', 'dialog:apply': 'the button that applies the action', 'dialog:close': 'the Close button',
  'dialog:preview-result': 'the preview', schedule: 'the instalment schedule', 'nav:schedule': 'the Schedule tab', comparison: 'the comparison',
};
const nameOf = (selector: string) => {
  const key = /^\[data-tour="(.+)"\]$/.exec(selector)?.[1] ?? selector;
  if (names[key]) return names[key];
  if (key.startsWith('action:')) return 'the action button';
  const field = /^\[name="(.+)"\]$/.exec(selector)?.[1];
  return field ? `the ${field.replace(/\\/g, '').replace(/_/g, ' ')} field` : 'a part of the screen';
};

export const aborted = () => new DOMException('The tour step was stopped.', 'AbortError');
export const isAbort = (failure: unknown) => failure instanceof DOMException && failure.name === 'AbortError';

export const LEFT_SCREEN = "This step plays on the tour's own screen, and the page moved elsewhere. Press Next to go back to it.";

/**
 * A signal that aborts with `signal`, or as soon as the hash stops satisfying `here`: a play acts on the screen it
 * started on, never on another account or product the visitor went to meanwhile. `rethrow` turns such a stop into
 * the visitor-facing failure.
 */
export function whileHere(here: (hash: string) => boolean, signal: AbortSignal | undefined) {
  const controller = new AbortController();
  let left = !here(location.hash);
  const check = () => { if (!here(location.hash)) { left = true; controller.abort(); } };
  const forward = () => controller.abort();
  if (left || signal?.aborted) controller.abort();
  addEventListener('hashchange', check);
  signal?.addEventListener('abort', forward, { once: true });
  return {
    signal: controller.signal,
    rethrow(failure: unknown): never { throw left && !signal?.aborted ? new Error(LEFT_SCREEN) : failure; },
    stop() { removeEventListener('hashchange', check); signal?.removeEventListener('abort', forward); },
  };
}

export function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) { reject(aborted()); return; }
    const stop = () => { clearTimeout(timer); reject(aborted()); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
    signal?.addEventListener('abort', stop, { once: true });
  });
}

const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

/** Waits for an enabled element, or fails after TIMEOUT. */
export async function find(selector: string, signal: AbortSignal | undefined, within: ParentNode = document): Promise<HTMLElement> {
  const started = performance.now();
  while (performance.now() - started < TIMEOUT) {
    const element = within.querySelector<HTMLElement>(selector);
    if (element && !element.hasAttribute('disabled') && element.getAttribute('aria-disabled') !== 'true') return element;
    await sleep(50, signal);
  }
  throw new Error(`The tour could not find ${nameOf(selector)}. Reset the scenario to start again.`);
}

const centre = (rect: DOMRect) => `translate(${rect.left + rect.width / 2}px, ${rect.top + rect.height / 2}px)`;

/** The pointer, made on first use where focus is (the Next button), so its first glide animates too. */
async function pointer(): Promise<HTMLElement> {
  const existing = document.querySelector<HTMLElement>('.tour-pointer');
  if (existing) return existing;
  const element = document.createElement('div');
  element.className = 'tour-pointer';
  element.setAttribute('aria-hidden', 'true');
  const from = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
    ? document.activeElement.getBoundingClientRect() : new DOMRect(innerWidth / 2, innerHeight / 2, 0, 0);
  element.style.transform = centre(from);
  document.body.append(element);
  await frame();
  return element;
}

export async function moveTo(target: HTMLElement, still: boolean, signal?: AbortSignal) {
  target.scrollIntoView({ block: 'nearest' });
  if (still) return;
  const hand = await pointer();
  if (signal?.aborted) throw aborted();
  hand.style.transform = centre(target.getBoundingClientRect());
  await sleep(450, signal);
}

export async function click(target: HTMLElement, still: boolean, signal?: AbortSignal) {
  await moveTo(target, still, signal);
  if (signal?.aborted) throw aborted();
  target.focus();
  target.click();
}

/** Sets a value the way typing would, so React's onChange and FormData see it. */
export function setValue(field: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) {
  const prototype = field instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
}

export async function typeInto(field: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string, still: boolean, signal?: AbortSignal) {
  await moveTo(field, still, signal);
  field.focus();
  // Date inputs and selects take whole values; text fields are typed character by character.
  if (still || field instanceof HTMLSelectElement || (field instanceof HTMLInputElement && (field.type === 'date' || field.type === 'checkbox'))) { setValue(field, value); return; }
  setValue(field, '');
  for (let i = 1; i <= value.length; i++) {
    if (signal?.aborted) throw aborted();
    setValue(field, value.slice(0, i));
    await sleep(70, signal);
  }
}

/** Waits until `check` returns a value, or fails after TIMEOUT. */
export async function until<T>(check: () => T | undefined | false, signal?: AbortSignal, what = 'the change'): Promise<T> {
  const started = performance.now();
  while (performance.now() - started < TIMEOUT) {
    const found = check();
    if (found) return found;
    await sleep(50, signal);
  }
  throw new Error(`The tour could not see ${what}. Reset the scenario to start again.`);
}

/** Closes a dialog the way Escape would (Radix listens on the document). */
function dismiss(dialog: HTMLElement) {
  dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
}

/**
 * Plays an action step through the real UI: opens its dialog, types its values, previews, then applies.
 * Resolves once the dialog has closed; rejects if an element does not appear within five seconds.
 * Aborting the signal stops the play (rejecting with an AbortError) and closes the dialog it opened.
 * Under prefers-reduced-motion the pointer stays hidden and values appear at once.
 * A step that expects a refusal is never applied: `advanced` says whether the refusal moved the tour on. If it did not
 * (the engine refused for another reason, or accepted the action), the play fails and leaves the dialog for the visitor.
 */
export async function playStep(step: TourStep, options: { reducedMotion?: boolean; signal?: AbortSignal; advanced?: () => boolean } = {}): Promise<void> {
  if (!step.control) return;
  const { signal } = options;
  const still = options.reducedMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches;
  let opened: HTMLElement | undefined, clicked = false;
  try {
    if (signal?.aborted) throw aborted();
    await click(await find(`[data-tour="action:${CSS.escape(step.control)}"]`, signal), still, signal);
    clicked = true;
    const dialog = opened = await find('[data-tour="dialog"]', signal);
    for (const [name, value] of Object.entries(step.values ?? {})) {
      const field = await find(`[name="${CSS.escape(name)}"]`, signal, dialog) as HTMLInputElement | HTMLSelectElement;
      if (field.value === String(value)) continue;
      await typeInto(field, String(value), still, signal);
    }
    // A forecast dialog has no Preview button: its one button runs the projection.
    const previewing = isPreviewOnly(step) && !dialog.querySelector('[data-tour="dialog:preview"]') ? 'dialog:apply' : 'dialog:preview';
    await click(await find(`[data-tour="${previewing}"]`, signal, dialog), still, signal);
    const refused = step.expect?.refused !== undefined;
    const outcome = await until(() => dialog.querySelector('[data-tour="dialog:preview-result"]') ? 'preview'
      : refused && dialog.querySelector('[data-tour="dialog:error"]') ? 'error' : undefined, signal, 'the preview');
    if (!still) await sleep(1200, signal);
    if (outcome === 'error') {
      // The engine refused. The tour moves on only for the refusal the step expects; any other leaves the dialog open with its message.
      if (options.advanced && !options.advanced()) throw new Error('The engine refused this action, but not for the reason this step shows. See the message in the dialog.');
      await click(await find('[data-tour="dialog:close"]', signal, dialog), still, signal);
      return;
    }
    if (refused) {
      // The engine accepted what the step expects it to refuse: never apply it.
      throw new Error('The engine accepted this action, but this step expects it to be refused. The account now differs from the tour.');
    }
    if (isPreviewOnly(step)) {
      // Not Escape: that would stop the very play that is closing the dialog.
      await click(await find('[data-tour="dialog:close"]', signal, dialog), still, signal);
      const closed = performance.now();
      while (document.contains(dialog) && performance.now() - closed < TIMEOUT) await sleep(50, signal);
      if (document.contains(dialog)) throw new Error('The dialog did not close');
      return;
    }
    await click(await find('[data-tour="dialog:apply"]', signal, dialog), still, signal);
    const started = performance.now();
    while (document.contains(dialog) && performance.now() - started < TIMEOUT) await sleep(50, signal);
    if (document.contains(dialog)) throw new Error('The action did not finish. Reset the scenario to start again.');
  } catch (failure) {
    const dialog = opened ?? (clicked ? document.querySelector<HTMLElement>('[data-tour="dialog"]') : null);
    if (isAbort(failure) && dialog && document.contains(dialog)) dismiss(dialog);
    throw failure;
  } finally {
    document.querySelector('.tour-pointer')?.remove();
  }
}
