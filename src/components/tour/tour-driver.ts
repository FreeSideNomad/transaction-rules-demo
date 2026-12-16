import type { TourStep } from '../../account-api';

const TIMEOUT = 5000;
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Waits for an enabled element, or fails after TIMEOUT. */
async function find(selector: string, within: ParentNode = document): Promise<HTMLElement> {
  const started = performance.now();
  while (performance.now() - started < TIMEOUT) {
    const element = within.querySelector<HTMLElement>(selector);
    if (element && !element.hasAttribute('disabled') && element.getAttribute('aria-disabled') !== 'true') return element;
    await sleep(50);
  }
  throw new Error('The tour could not find ' + selector + '. Reset the scenario to start again.');
}

function pointer(): HTMLElement {
  let element = document.querySelector<HTMLElement>('.tour-pointer');
  if (!element) {
    element = document.createElement('div');
    element.className = 'tour-pointer';
    element.setAttribute('aria-hidden', 'true');
    document.body.append(element);
  }
  return element;
}

async function moveTo(target: HTMLElement, still: boolean) {
  target.scrollIntoView({ block: 'nearest' });
  if (still) return;
  const rect = target.getBoundingClientRect();
  const hand = pointer();
  hand.style.transform = `translate(${rect.left + rect.width / 2}px, ${rect.top + rect.height / 2}px)`;
  await sleep(450);
}

async function click(target: HTMLElement, still: boolean) {
  await moveTo(target, still);
  target.focus();
  target.click();
}

/** Sets a value the way typing would, so React's onChange and FormData see it. */
function setValue(field: HTMLInputElement | HTMLSelectElement, value: string) {
  const prototype = field instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
}

async function type(field: HTMLInputElement | HTMLSelectElement, value: string, still: boolean) {
  await moveTo(field, still);
  field.focus();
  // Date inputs and selects take whole values; text fields are typed character by character.
  if (still || field instanceof HTMLSelectElement || field.type === 'date') { setValue(field, value); return; }
  setValue(field, '');
  for (let i = 1; i <= value.length; i++) { setValue(field, value.slice(0, i)); await sleep(70); }
}

/**
 * Plays an action step through the real UI: opens its dialog, types its values, previews, then applies.
 * Resolves once the dialog has closed; rejects if an element does not appear within five seconds.
 * Under prefers-reduced-motion the pointer stays hidden and values appear at once.
 */
export async function playStep(step: TourStep, options: { reducedMotion?: boolean } = {}): Promise<void> {
  if (!step.control) return;
  const still = options.reducedMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches;
  try {
    await click(await find(`[data-tour="action:${CSS.escape(step.control)}"]`), still);
    const dialog = await find('[data-tour="dialog"]');
    for (const [name, value] of Object.entries(step.values ?? {})) {
      const field = await find(`[name="${CSS.escape(name)}"]`, dialog) as HTMLInputElement | HTMLSelectElement;
      await type(field, String(value), still);
    }
    await click(await find('[data-tour="dialog:preview"]', dialog), still);
    await find('table', dialog);
    if (!still) await sleep(1200);
    await click(await find('[data-tour="dialog:apply"]', dialog), still);
    const started = performance.now();
    while (document.contains(dialog) && performance.now() - started < TIMEOUT) await sleep(50);
    if (document.contains(dialog)) throw new Error('The action did not finish. Reset the scenario to start again.');
  } finally {
    document.querySelector('.tour-pointer')?.remove();
  }
}
