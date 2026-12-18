import React, { createContext, useContext, useEffect, useState } from 'react';
import catalogText from './catalog.txt?raw';

const pairs = catalogText.trim().split(/\r?\n/).map(line => line.split('|'));
const toEnglish = new Map();
const toMarathi = new Map();
for (const [mr, en] of pairs) {
  if (!mr || !en) continue;
  if (!toEnglish.has(mr)) toEnglish.set(mr, en);
  if (!toMarathi.has(en)) toMarathi.set(en, mr);
}

function compileTemplates(dictionary) {
  return [...dictionary].filter(([source]) => source.includes('{0}')).map(([source, target]) => {
    const pattern = source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\\\{\d+\\\}/g, '(.+?)');
    return [new RegExp('^' + pattern + '$', 's'), target];
  });
}

const englishTemplates = compileTemplates(toEnglish);
const marathiTemplates = compileTemplates(toMarathi);

export function translate(value, language) {
  if (typeof value !== 'string' || !value.trim()) return value;
  const dictionary = language === 'en' ? toEnglish : toMarathi;
  const templates = language === 'en' ? englishTemplates : marathiTemplates;
  const trimmed = value.trim();
  let translated = dictionary.get(trimmed);
  if (translated === undefined) {
    for (const [pattern, target] of templates) {
      const match = trimmed.match(pattern);
      if (match) {
        translated = target.replace(/\{(\d+)\}/g, (_, index) => match[Number(index)+1] || '');
        break;
      }
    }
  }
  // Older labels included English glosses in parentheses. The selected Marathi
  // view can omit those glosses while retaining meaningful units and abbreviations.
  if (language === 'mr' && (translated !== undefined || toEnglish.has(trimmed))) {
    translated = (translated ?? trimmed).replace(/\s+\(([A-Za-z][A-Za-z0-9 /₹&_-]*)\)/g, (match, gloss) => {
      if (['IST', 'SETUP_KEY', 'UPI', 'PDF', 'CSV', 'INR'].includes(gloss)) return match;
      return gloss.includes('₹') ? ' (₹)' : '';
    });
  }
  if (translated === undefined) return value;
  return value.replace(trimmed, () => translated);
}

const storedLanguage = () => typeof localStorage !== 'undefined' && localStorage.getItem('dashboardLang') === 'en' ? 'en' : 'mr';
const LanguageContext = createContext(null);

export function LanguageProvider({ children }) {
  const [language, setLanguage] = useState(storedLanguage);
  useEffect(() => {
    localStorage.setItem('dashboardLang', language);
    document.documentElement.lang = language;
  }, [language]);
  return <LanguageContext.Provider value={{ language, setLanguage }}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  const language = context?.language || storedLanguage();
  return {
    language,
    setLanguage: context?.setLanguage || (() => {}),
    t: (mr, en) => language === 'en' ? en : mr,
    tr: value => translate(value, language)
  };
}

export function LanguageToggle({ className = '' }) {
  const { language, setLanguage } = useLanguage();
  return <div className={'language-toggle ' + className} role="group" aria-label="Language / भाषा">
    <button type="button" lang="mr" aria-pressed={language === 'mr'} onClick={() => setLanguage('mr')}>मराठी</button>
    <button type="button" lang="en" aria-pressed={language === 'en'} onClick={() => setLanguage('en')}>English</button>
  </div>;
}
