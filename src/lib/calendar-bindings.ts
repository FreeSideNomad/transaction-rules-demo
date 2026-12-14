export const NOTE_LIMIT = 200;

type Binding = { name: string; revision: string; number: number };
type Option = { revision: string; number: number };

// "Calendars: <name> revision N" for each binding whose selection differs from the base.
export function calendarNote(bindings: Binding[], chosen: Record<string, string>, options: Record<string, Option[]>): string {
  return bindings
    .filter(binding => chosen[binding.name] !== binding.revision)
    .map(binding => {
      const number = options[binding.name]?.find(item => item.revision === chosen[binding.name])?.number ?? binding.number;
      return 'Calendars: ' + binding.name + ' revision ' + number;
    })
    .join(', ')
    .slice(0, NOTE_LIMIT);
}

export function bindParam(hash: string): string | undefined {
  const query = hash.split('?')[1] ?? '';
  return new URLSearchParams(query).get('bind') || undefined;
}
