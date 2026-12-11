/** Supported interface languages. Azerbaijani is the default. Russian is assumed, not yet confirmed. */
export const LOCALES = ['az', 'en', 'ru'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'az';
export const DEFAULT_CURRENCY = 'AZN';
export const DEFAULT_TIMEZONE = 'Asia/Baku';
