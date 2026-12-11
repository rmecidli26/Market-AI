import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import az_common from '../locales/az/common.json';
import az_dashboard from '../locales/az/dashboard.json';
import az_products from '../locales/az/products.json';
import az_categories from '../locales/az/categories.json';
import az_inventory from '../locales/az/inventory.json';
import az_discounts from '../locales/az/discounts.json';
import az_boycott from '../locales/az/boycott.json';
import az_reports from '../locales/az/reports.json';
import az_settings from '../locales/az/settings.json';
import az_modules from '../locales/az/modules.json';
import en_common from '../locales/en/common.json';
import en_dashboard from '../locales/en/dashboard.json';
import en_products from '../locales/en/products.json';
import en_categories from '../locales/en/categories.json';
import en_inventory from '../locales/en/inventory.json';
import en_discounts from '../locales/en/discounts.json';
import en_boycott from '../locales/en/boycott.json';
import en_reports from '../locales/en/reports.json';
import en_settings from '../locales/en/settings.json';
import en_modules from '../locales/en/modules.json';

/* Translations are split per area (locales/<lang>/<area>.json) and merged into one namespace, so every key keeps
   its full path (e.g. "products.title" lives in locales/az/products.json under "products"). */
type Dict = Record<string, unknown>;
const merge = (...parts: Dict[]): Dict => Object.assign({}, ...parts);
const az = merge(az_common, az_dashboard, az_products, az_categories, az_inventory, az_discounts, az_boycott, az_reports, az_settings, az_modules);
const en = merge(en_common, en_dashboard, en_products, en_categories, en_inventory, en_discounts, en_boycott, en_reports, en_settings, en_modules);

export const LANG_KEY = 'marketai.lang';
const read = () => { try { return localStorage.getItem(LANG_KEY) ?? localStorage.getItem('freshmart.lang'); } catch { return null; } };
const saved = typeof localStorage !== 'undefined' ? read() : null;

i18n.use(initReactI18next).init({
  resources: { az: { translation: az }, en: { translation: en } },
  lng: saved === 'en' ? 'en' : 'az', // Azerbaijani is the default language
  fallbackLng: 'az',
  interpolation: { escapeValue: false },
  returnNull: false,
});
document.documentElement.lang = i18n.language;

export function setLanguage(lng: 'en' | 'az') {
  i18n.changeLanguage(lng);
  try {
    localStorage.setItem(LANG_KEY, lng);
  } catch {
    /* storage unavailable */
  }
  document.documentElement.lang = lng;
}

/** Locale for numbers and dates: az-AZ for Azerbaijani, en-US for English. */
export const locale = () => (i18n.language === 'az' ? 'az-AZ' : 'en-US');

let currency = 'AZN';
/** Currency code from Settings -> Currency (AZN by default). */
export const setCurrency = (c: string) => { currency = c || 'AZN'; };
export const getCurrency = () => currency;

export default i18n;
