export const CALENDARS_IN_CONFIGURATION = 'Choose calendars with the selects above, not in the configuration.';

type Configuration = Record<string, unknown>;

// With bindings, the selects own the calendars; the editable text carries none.
export function withoutCalendars(configuration: Configuration, bound: boolean): Configuration {
  if (!bound || !('calendars' in configuration)) return configuration;
  const { calendars: _calendars, ...rest } = configuration;
  return rest;
}

// A message when the configuration carries calendars the bindings would overwrite.
export function calendarsKeyProblem(text: string, bound: boolean): string | undefined {
  if (!bound) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value) && 'calendars' in value) return CALENDARS_IN_CONFIGURATION;
  } catch {
    // Invalid JSON is reported when publishing or validating.
  }
  return undefined;
}

// A full configuration for validation: the chosen calendar bodies stand in for the key the server fills on publish.
export function withBoundCalendars(configuration: Configuration, bodies: Record<string, unknown>[]): Configuration {
  return { ...configuration, calendars: bodies };
}
