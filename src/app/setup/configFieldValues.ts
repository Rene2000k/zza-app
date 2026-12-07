import type { DisplayConfig } from '../config';

/**
 * The query parameters that pick what a display shows — the ones the shared fields set and, in
 * the quick switch, replace. A new field is added here, and the rest follows from it.
 */
export const FIELD_KEYS = [
  'station',
  'platform',
  'design',
  'provider',
  'formationProvider',
] as const satisfies readonly (keyof DisplayConfig)[];

/** The fields' values as typed — validated by the caller. */
export type ConfigFieldValues = { readonly [Key in (typeof FIELD_KEYS)[number]]: string };

/** A configuration's fields as the form shows them; no platform is an empty field. */
export const fieldValuesOf = (config: DisplayConfig): ConfigFieldValues => ({
  station: config.station,
  platform: config.platform ?? '',
  design: config.design,
  provider: config.provider,
  formationProvider: config.formationProvider,
});

/**
 * The fields as query parameters, trimmed. An empty platform means the whole station, so it is
 * left out; any other field stays, even empty, so the display names it as wrong instead of
 * quietly falling back to its default.
 */
export const fieldParams = (values: ConfigFieldValues): Record<string, string> =>
  Object.fromEntries(
    FIELD_KEYS.map((key): [string, string] => [key, values[key].trim()]).filter(
      ([key, value]) => key !== 'platform' || value !== '',
    ),
  );
