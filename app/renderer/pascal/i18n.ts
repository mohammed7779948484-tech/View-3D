/**
 * Our strings in Pascal's window: the same Arabic and English as the main window, but only our panel
 * follows the language (it sets its own `dir`); Pascal's own UI stays English and left to right (0008).
 */
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import ar from '../i18n/ar.json';
import en from '../i18n/en.json';

export const i18n = i18next.createInstance();

void i18n.use(initReactI18next).init({
  lng: 'en',
  resources: { en: { translation: en }, ar: { translation: ar } },
  initAsync: false,
  interpolation: { escapeValue: false },
});
