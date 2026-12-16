export const NOTE_LIMIT = 200;

export function bindParam(hash: string): string | undefined {
  const query = hash.split('?')[1] ?? '';
  return new URLSearchParams(query).get('bind') || undefined;
}
