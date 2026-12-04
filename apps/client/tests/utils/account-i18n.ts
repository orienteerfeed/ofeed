import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import enCommon from '@/i18n/locales/en/common.json';
import enTranslation from '@/i18n/locales/en/translation.json';

/**
 * Initialises i18next synchronously with the English resources so page tests
 * assert real copy. Import this module before rendering.
 */
void i18n.use(initReactI18next).init({
  lng: 'en',
  fallbackLng: 'en',
  ns: ['translation', 'common'],
  defaultNS: 'translation',
  resources: { en: { translation: enTranslation, common: enCommon } },
  interpolation: { escapeValue: false },
  initAsync: false,
});

export { i18n };
