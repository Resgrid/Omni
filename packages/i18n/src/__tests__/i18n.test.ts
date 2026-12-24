import fs from 'node:fs';
import path from 'node:path';

import type * as ConfigIndex from '@resgrid/config';

import type * as I18nIndex from '../index';

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  I18nManager: { isRTL: false, allowRTL: jest.fn(), forceRTL: jest.fn() },
}));
jest.mock('expo-localization', () => ({ getLocales: jest.fn(() => [{ languageCode: 'en', languageTag: 'en-US' }]) }));

type I18nModule = typeof I18nIndex;
type ConfigModule = typeof ConfigIndex;

const rn = jest.requireMock('react-native') as { Platform: { OS: string }; I18nManager: { isRTL: boolean; allowRTL: jest.Mock; forceRTL: jest.Mock } };
const localization = jest.requireMock('expo-localization') as { getLocales: jest.Mock };

const readManifest = (id: string): unknown => JSON.parse(fs.readFileSync(path.resolve(__dirname, `../../../../apps/omni/variants/${id}/variant.json`), 'utf8'));

/** A fresh copy of the package (its i18next instance is a module singleton), optionally with an active variant. */
const load = (variantId?: string): { i18nModule: I18nModule; config: ConfigModule } => {
  let i18nModule!: I18nModule;
  let config!: ConfigModule;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- a fresh module registry needs require()
    config = require('@resgrid/config');
    if (variantId) config.setActiveVariant(config.parseVariantManifest(readManifest(variantId)));
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- a fresh module registry needs require()
    i18nModule = require('../index');
  });
  return { i18nModule, config };
};

// eslint-disable-next-line @typescript-eslint/no-require-imports -- resources looked up by namespace name
const resourcesFor = (ns: string) => require(`../resources/${ns}`)[`${ns}Resources`];

describe('@resgrid/i18n', () => {
  beforeEach(() => {
    rn.Platform.OS = 'ios';
    rn.I18nManager.isRTL = false;
    rn.I18nManager.allowRTL.mockClear();
    rn.I18nManager.forceRTL.mockClear();
    localization.getLocales.mockReturnValue([{ languageCode: 'en', languageTag: 'en-US' }]);
  });

  describe('namespaces', () => {
    it('uses the active variant as default namespace with common as fallback', () => {
      const { i18nModule } = load('unit');
      const i18n = i18nModule.initI18n({ variantResources: resourcesFor('unit') });
      expect(i18n.options.defaultNS).toBe('unit');
      expect([i18n.options.fallbackNS].flat()).toEqual(['common']);
      // Unit keeps its own wording (a listed variant override) ...
      expect(i18n.t('settings.realtime_geolocation_warning')).toMatch(/^This feature sends this unit's location/);
      // ... and falls back to common for shared keys.
      expect(i18n.t('common.ok')).toBe('OK');
    });

    it('resolves the same flat key from common for a variant without an override', () => {
      const { i18nModule } = load('responder');
      const i18n = i18nModule.initI18n({ variantResources: resourcesFor('responder') });
      expect(i18n.t('login.login_button')).toBe('Login');
    });

    it('defaults to the common namespace when no variant is active', () => {
      const { i18nModule } = load();
      const i18n = i18nModule.initI18n();
      expect(i18n.options.defaultNS).toBe('common');
      expect(i18n.t('common.cancel')).toBe('Cancel');
    });
  });

  describe('plurals (i18next v4 keys)', () => {
    it('uses `_one` for one and the base key for every other category', async () => {
      const { i18nModule } = load('responder');
      const i18n = i18nModule.initI18n({ language: 'en', variantResources: resourcesFor('responder') });
      expect(i18n.t('calendar.eventsCount', { count: 1 })).toBe('1 event');
      expect(i18n.t('calendar.eventsCount', { count: 0 })).toBe('0 events');
      expect(i18n.t('calendar.eventsCount', { count: 5 })).toBe('5 events');
      expect(i18n.t('pois.results_count', { count: 1 })).toBe('1 POI');
      expect(i18n.t('maps.poi.results', { count: 1 })).toBe('1 point of interest');

      // Polish has one/few/many/other; the files define `_one` and the base, so few and many use the base.
      await i18nModule.setLanguage('pl');
      expect(i18n.t('calendar.eventsCount', { count: 1 })).toBe('1 wydarzenie');
      expect(i18n.t('calendar.eventsCount', { count: 5 })).toBe('5 wydarzeń');
    });
  });

  describe('{{appName}}', () => {
    it('interpolates the active variant name by default', () => {
      const { i18nModule } = load('ic');
      const i18n = i18nModule.initI18n({ variantResources: resourcesFor('ic') });
      const name = (readManifest('ic') as { identity: { name: string } }).identity.name;
      expect(i18n.t('app.title')).toBe(name);
      expect(i18n.t('login.subtitle')).toBe(`Enter your credentials to access ${name}`);
    });

    it('accepts an explicit product name and lets callers override per call', () => {
      const { i18nModule } = load();
      const i18n = i18nModule.initI18n({ appName: 'Resgrid Test' });
      expect(i18n.t('app.title')).toBe('Resgrid Test');
      expect(i18n.t('app.title', { appName: 'Other' })).toBe('Other');
    });
  });

  describe('language', () => {
    it('uses a supported stored choice, else the first supported device locale, else English', () => {
      localization.getLocales.mockReturnValue([{ languageCode: 'ja' }, { languageCode: 'pl' }]);
      expect(load().i18nModule.initI18n({ language: 'de' }).language).toBe('de');
      expect(load().i18nModule.initI18n({ language: 'pt' }).language).toBe('pl');
      localization.getLocales.mockReturnValue([{ languageCode: 'ja' }]);
      expect(load().i18nModule.initI18n().language).toBe('en');
    });

    it('switches language, clears the translate cache and notifies subscribers', async () => {
      const { i18nModule } = load();
      i18nModule.initI18n({ language: 'en' });
      expect(i18nModule.translate('common.cancel')).toBe('Cancel');
      const changes: unknown[] = [];
      const off = i18nModule.onLanguageChanged((c) => changes.push(c));

      await i18nModule.setLanguage('de');
      expect(i18nModule.getCurrentLanguage()).toBe('de');
      expect(i18nModule.translate('common.cancel')).toBe('Abbrechen');
      expect(changes).toEqual([{ language: 'de', previous: 'en', isRTL: false, requiresReload: false }]);

      off();
      await i18nModule.setLanguage('fr');
      expect(changes).toHaveLength(1);
    });

    it('bundles English only and loads the chosen language on demand', async () => {
      const { i18nModule } = load('unit');
      const i18n = i18nModule.initI18n({ language: 'de', variantResources: resourcesFor('unit') });
      expect(i18n.language).toBe('de');
      expect(i18n.hasResourceBundle('de', 'common')).toBe(false);
      // Until the strings arrive the English fallback shows, never the key.
      expect(i18nModule.translate('common.cancel')).toBe('Cancel');

      await expect(i18nModule.loadLanguage('de')).resolves.toBe(true);
      expect(i18n.hasResourceBundle('de', 'common')).toBe(true);
      expect(i18n.hasResourceBundle('de', 'unit')).toBe(true);
      // The translate cache is cleared when the strings are added.
      expect(i18nModule.translate('common.cancel')).toBe('Abbrechen');
      expect(i18n.t('settings.realtime_geolocation_warning')).toMatch(/^Diese Funktion sendet den Standort dieser Einheit/);
    });

    it('stays on English when a language fails to load and tries again on the next call', async () => {
      const { i18nModule } = load('unit');
      // setLanguage tries once, the language change once more; both fail while offline.
      const de = jest
        .fn()
        .mockRejectedValueOnce(new Error('offline'))
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue({ default: { greeting: 'Hallo' } });
      const loaders = Object.fromEntries(['ar', 'de', 'el', 'es', 'fr', 'it', 'nl', 'pl', 'sv', 'uk'].map((lang) => [lang, lang === 'de' ? de : jest.fn().mockResolvedValue({ default: {} })]));
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      const i18n = i18nModule.initI18n({ language: 'en', variantResources: { en: { greeting: 'Hello' }, loaders } as never });

      await expect(i18nModule.setLanguage('de')).resolves.toBe(true);
      await new Promise((resolve) => setImmediate(resolve));
      expect(i18n.language).toBe('de');
      expect(i18n.t('greeting')).toBe('Hello');

      await expect(i18nModule.loadLanguage('de')).resolves.toBe(true);
      expect(i18n.t('greeting')).toBe('Hallo');
      expect(de).toHaveBeenCalledTimes(3);
      warn.mockRestore();
    });

    it('choosing the current language again loads strings that failed to load at startup', async () => {
      const { i18nModule } = load('unit');
      const de = jest
        .fn()
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue({ default: { greeting: 'Hallo' } });
      const loaders = Object.fromEntries(['ar', 'de', 'el', 'es', 'fr', 'it', 'nl', 'pl', 'sv', 'uk'].map((lang) => [lang, lang === 'de' ? de : jest.fn().mockResolvedValue({ default: {} })]));
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      const i18n = i18nModule.initI18n({ language: 'de', variantResources: { en: { greeting: 'Hello' }, loaders } as never });
      await new Promise((resolve) => setImmediate(resolve));
      expect(i18n.language).toBe('de');
      expect(i18n.t('greeting')).toBe('Hello');

      await expect(i18nModule.setLanguage('de')).resolves.toBe(true);
      expect(i18n.t('greeting')).toBe('Hallo');
      expect(de).toHaveBeenCalledTimes(2);
      warn.mockRestore();
    });

    it('keeps the latest choice when an earlier one finishes loading after it', async () => {
      const { i18nModule } = load('unit');
      let resolveDe!: (module: { default: Record<string, string> }) => void;
      const de = jest.fn(() => new Promise<{ default: Record<string, string> }>((resolve) => (resolveDe = resolve)));
      const loaders = Object.fromEntries(['ar', 'de', 'el', 'es', 'fr', 'it', 'nl', 'pl', 'sv', 'uk'].map((lang) => [lang, lang === 'de' ? de : jest.fn().mockResolvedValue({ default: { greeting: 'Bonjour' } })]));
      const i18n = i18nModule.initI18n({ language: 'en', variantResources: { en: { greeting: 'Hello' }, loaders } as never });

      const first = i18nModule.setLanguage('de');
      await expect(i18nModule.setLanguage('fr')).resolves.toBe(true);
      expect(i18n.language).toBe('fr');

      resolveDe({ default: { greeting: 'Hallo' } });
      await expect(first).resolves.toBe(false);
      expect(i18n.language).toBe('fr');
      expect(i18n.t('greeting')).toBe('Bonjour');
    });

    it('loads a variant namespace that had no resources at first once a later init passes them', async () => {
      const { i18nModule } = load('unit');
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      const i18n = i18nModule.initI18n({ language: 'de' });
      await i18nModule.loadLanguage('de');
      expect(i18n.hasResourceBundle('de', 'unit')).toBe(false);

      i18nModule.initI18n({ language: 'de', variantResources: resourcesFor('unit') });
      await i18nModule.loadLanguage('de');
      expect(i18n.hasResourceBundle('de', 'unit')).toBe(true);
      expect(i18n.t('settings.realtime_geolocation_warning')).toMatch(/^Diese Funktion sendet den Standort dieser Einheit/);
      warn.mockRestore();
    });

    it('translate() interpolates options and memoizes per options', () => {
      const { i18nModule } = load();
      i18nModule.initI18n({ language: 'en' });
      expect(i18nModule.translate('weather_alerts.moreAlerts', { count: 3 })).toBe('+3 more alerts');
      expect(i18nModule.translate('weather_alerts.moreAlerts', { count: 4 })).toBe('+4 more alerts');
    });

    it('rejects unsupported languages and ignores a no-op change', async () => {
      const { i18nModule } = load();
      i18nModule.initI18n({ language: 'en' });
      await expect(i18nModule.setLanguage('pt' as never)).rejects.toThrow('Unsupported language');
      const listener = jest.fn();
      i18nModule.onLanguageChanged(listener);
      await i18nModule.setLanguage('en');
      expect(listener).not.toHaveBeenCalled();
    });
  });

  describe('RTL', () => {
    it('forces RTL for Arabic on native and reports that a reload is needed', async () => {
      const { i18nModule } = load();
      i18nModule.initI18n({ language: 'en' });
      const changes: { requiresReload: boolean; isRTL: boolean }[] = [];
      i18nModule.onLanguageChanged((c) => changes.push(c));

      await i18nModule.setLanguage('ar');
      expect(rn.I18nManager.forceRTL).toHaveBeenLastCalledWith(true);
      expect(rn.I18nManager.allowRTL).toHaveBeenLastCalledWith(true);
      expect(changes[0]).toEqual(expect.objectContaining({ isRTL: true, requiresReload: true }));
      expect(i18nModule.isRTL()).toBe(true);
      expect(i18nModule.translate('common.cancel')).toBe('إلغاء');
    });

    it('applies LTR at init for LTR languages', () => {
      load().i18nModule.initI18n({ language: 'sv' });
      expect(rn.I18nManager.forceRTL).toHaveBeenLastCalledWith(false);
    });

    it('sets dir and lang on the document on web, without a reload', async () => {
      rn.Platform.OS = 'web';
      const documentElement = { dir: '', lang: '' };
      Object.defineProperty(globalThis, 'document', { value: { documentElement }, configurable: true, writable: true });
      const { i18nModule } = load();
      i18nModule.initI18n({ language: 'en' });
      const changes: { requiresReload: boolean }[] = [];
      i18nModule.onLanguageChanged((c) => changes.push(c));

      await i18nModule.setLanguage('ar');
      expect(documentElement).toEqual({ dir: 'rtl', lang: 'ar' });
      expect(changes[0].requiresReload).toBe(false);
      expect(rn.I18nManager.forceRTL).not.toHaveBeenCalled();
      Object.defineProperty(globalThis, 'document', { value: undefined, configurable: true, writable: true });
    });
  });

  it('re-initialising updates language, product name and resources in place', () => {
    const { i18nModule } = load();
    const first = i18nModule.initI18n({ language: 'en', appName: 'One' });
    const second = i18nModule.initI18n({ language: 'it', appName: 'Two', variantId: 'dispatch', variantResources: resourcesFor('dispatch') });
    expect(second).toBe(first);
    expect(second.language).toBe('it');
    expect(second.options.defaultNS).toBe('dispatch');
    expect(second.t('app.title')).toBe('Two');
  });
});
