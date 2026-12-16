type Configuration = Record<string, unknown>;

// With bindings, the selects own the calendars; the editable text carries none.
export function withoutCalendars(configuration: Configuration, bound: boolean): Configuration {
  if (!bound || !('calendars' in configuration)) return configuration;
  const { calendars: _calendars, ...rest } = configuration;
  return rest;
}

// A full configuration for validation: the chosen calendar bodies stand in for the key the server fills on publish.
export function withBoundCalendars(configuration: Configuration, bodies: Record<string, unknown>[]): Configuration {
  return { ...configuration, calendars: bodies };
}
