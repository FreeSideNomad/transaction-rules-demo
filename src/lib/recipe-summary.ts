import type { AccountTypeDisplay } from '../account-api';
import { labelOf, modeLabels } from './presentation';

export type Opening = AccountTypeDisplay['opening'];
export type Source = Opening['properties'][string];
export interface SummaryContext {
  currency: string;
  fieldLabel: (id: string) => string;
  transactionLabel: (name: string) => string;
}
export interface RecipeSummary {
  offers: string;
  asks: string[];
  sets: string[];
  transaction?: string;
  then: string[];
  sections: string[];
}

export function contextOf(display: AccountTypeDisplay): SummaryContext {
  const { opening } = display;
  return {
    currency: opening.currency_fixed ?? opening.currency_default,
    fieldLabel: id => opening.fields.find(field => field.id === id)?.label ?? id,
    transactionLabel: name => labelOf(display.transaction_types, name),
  };
}

export function describeField(field: Opening['fields'][number], currency: string): string {
  const parts: string[] = [];
  switch (field.unit) {
    case 'currency': parts.push(currency); break;
    case 'percent': parts.push('%'); break;
    case 'rate': parts.push('rate'); break;
    case 'years':
    case 'months':
    case 'days': parts.push(field.unit); break;
  }
  if (field.type === 'date') parts.push('date');
  if (field.type === 'choice') parts.push('one of ' + (field.options ?? []).map(option => option.label).join(', '));
  if (field.required) parts.push('required');
  if (field.min !== undefined && field.max !== undefined) parts.push(`${field.min}–${field.max}`);
  else if (field.min !== undefined) parts.push(`at least ${field.min}`);
  else if (field.max !== undefined) parts.push(`at most ${field.max}`);
  if (field.default !== undefined) parts.push(`default ${field.default}`);
  if (field.fixed !== undefined) parts.push(`fixed at ${field.fixed}`);
  return parts.length ? `${field.label} (${parts.join(', ')})` : field.label;
}

export function describeSource(source: Source, context: SummaryContext): string {
  switch (source.source) {
    case 'field': return context.fieldLabel(source.field);
    case 'fixed': return source.value;
    case 'opened_on': return 'opening date';
    case 'percent': return `${describeSource(source.of, context)} ÷ 100`;
    case 'date_offset': {
      const offsets = (['years', 'months', 'days'] as const).flatMap(unit => {
        const offset = source[unit];
        if (!offset) return [];
        return [` + ${describeSource(offset, context)} ${unit}`];
      });
      return describeSource(source.from, context) + offsets.join('');
    }
  }
}

function describeStep(step: NonNullable<Opening['steps']>[number], context: SummaryContext): string {
  switch (step.kind) {
    case 'solve': {
      const fixed = (step.fixed ?? []).map(entry => {
        const amount = describeSource(entry.amount, context);
        const count = entry.count ? describeSource(entry.count, context) : '';
        const what = entry.count && count !== '1' ? `${count} instalments` : 'instalment';
        return `fixing the ${entry.at} ${what} at ${amount}`;
      });
      const adjust = step.adjust_final ? ', adjusting the final instalment' : '';
      return `solves instalments from ${describeSource(step.from, context)}${adjust}${fixed.map(text => `, ${text}`).join('')}`;
    }
    case 'advance': return `runs day ends to ${describeSource(step.to, context)}`;
    case 'override': return `adds override ${step.id} from ${describeSource(step.from, context)}${step.to ? ` until ${describeSource(step.to, context)}` : ''}`;
  }
}

export function describeRecipe(opening: Opening, context: SummaryContext): RecipeSummary {
  const modes = opening.modes.map(mode => modeLabels[mode]).join(' and ');
  const currency = opening.currency_fixed ? `${opening.currency_fixed} (fixed)` : `${opening.currency_default} (default)`;
  let offers = `Offers: ${modes}. Currency: ${currency}.`;
  if (opening.opened_on_default) offers += ` Opening date defaults to ${opening.opened_on_default}.`;

  const byId = new Map(opening.fields.map(field => [field.id, field]));
  const asks = opening.layout.flatMap(group => group.fields).flatMap(id => {
    const field = byId.get(id);
    return field ? [describeField(field, context.currency)] : [];
  });
  const sets = [...Object.entries(opening.properties), ...Object.entries(opening.dates)]
    .map(([name, source]) => `${name} = ${describeSource(source, context)}`);

  let transaction: string | undefined;
  if (opening.opening_transaction) {
    const { transaction_type: type, amount } = opening.opening_transaction;
    const kind = typeof type === 'string' ? context.transactionLabel(type) : `the type chosen in ${describeSource(type, context)}`;
    transaction = `${kind} of ${describeSource(amount, context)} (live only)`;
  }

  const then = (opening.steps ?? []).map(step => describeStep(step, context));

  const sections = opening.layout.map(group =>
    `${group.title ?? 'Untitled'} (${group.fields.map(id => context.fieldLabel(id)).join(', ')})`);

  return { offers, asks, sets, transaction, then, sections };
}
