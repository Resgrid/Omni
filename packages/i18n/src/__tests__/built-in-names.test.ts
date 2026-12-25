import fs from 'node:fs';
import path from 'node:path';

import { builtInName } from '../built-in-names';
import { changeLanguage, initI18n, loadLanguage } from '../i18n';
import { SUPPORTED_LANGUAGES } from '../languages';

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  I18nManager: { isRTL: false, allowRTL: jest.fn(), forceRTL: jest.fn() },
}));

jest.mock('expo-localization', () => ({ getLocales: jest.fn(() => [{ languageCode: 'en', languageTag: 'en-US' }]) }));

const names = (language: string): Record<string, string> => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'translations', 'common', `${language}.json`), 'utf8')).built_in;

describe('builtInName', () => {
  it('returns the name as sent before translations are ready', () => {
    expect(builtInName('On Scene')).toBe('On Scene');
  });

  it("shows Resgrid's own names in the app's language and leaves a department's names as written", async () => {
    initI18n({ language: 'nl' });
    await loadLanguage('nl');

    expect(builtInName('On Scene')).toBe('Ter plaatse');
    expect(builtInName('Out Of Service')).toBe('Buiten dienst');
    expect(builtInName('High')).toBe('Hoog');
    expect(builtInName('In quarters')).toBe('In quarters');
    expect(builtInName('')).toBe('');
    expect(builtInName(null)).toBeNull();

    await changeLanguage('en');
    expect(builtInName('Out Of Service')).toBe('Out Of Service');
  });

  it('never gives two statuses the same name', () => {
    for (const language of SUPPORTED_LANGUAGES) {
      const all = Object.values(names(language));

      expect(new Set(all).size).toBe(all.length);
    }
  });
});
