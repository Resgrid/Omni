import type { VariantManifest } from '@resgrid/config';

import { DurableKv } from '../durable-kv';
import { importLegacyWebStorage } from '../legacy-web-import';
import { importLegacyPlatformStorage } from '../platform.web';
import { createWebKvBackend, defaultWebKeyLayout, RAW_LAYOUT_LEDGER_KEY, type StorageLike } from '../web-backend';

type Manifest = Pick<VariantManifest, 'id' | 'storage'>;

const DISPATCH: Manifest = { id: 'dispatch', storage: { mmkvId: 'ResgridDispatch', extraInstances: ['auth-storage', 'security-storage'] } };
const BIGBOARD: Manifest = { id: 'bigboard', storage: { mmkvId: 'ResgridUnit', extraInstances: ['auth-storage', 'security-storage', 'mmkv.default'] } };
const UNIT: Manifest = { id: 'unit', storage: { mmkvId: 'ResgridUnit', extraInstances: [] } };

const createStorage = (initial: Record<string, string>, refuse: (key: string) => boolean = () => false): StorageLike & { dump(): Record<string, string> } => {
  const map = new Map(Object.entries(initial));

  return {
    get length() {
      return map.size;
    },
    key: (index) => Array.from(map.keys())[index] ?? null,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      if (refuse(key)) throw new Error('QuotaExceededError');
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    dump: () => Object.fromEntries(map),
  };
};

/** The instance as Omni opens it. */
const open = (manifest: Manifest, id: string, storage: StorageLike): DurableKv => new DurableKv(createWebKvBackend({ id, layout: defaultWebKeyLayout(manifest.id), storage }));

const LEGACY_DISPATCH = {
  'auth-storage:auth-storage': '{"state":{"refreshToken":"r1"},"version":0}',
  'security-storage:security-storage': '{"state":{"rights":null},"version":0}',
  baseUrl: '"https://dispatch.example.com/api/v4"',
  SHARED_INSTALLATION: '{"shared":true,"label":"Desk 1"}',
  'records-field-storage': '{"state":{"drafts":[1]},"version":0}',
  api_cache_calls: '{"data":[]}',
};

const LEGACY_BIGBOARD = {
  'mmkv.auth-storage.auth-storage': '{"state":{"refreshToken":"r2"},"version":0}',
  'mmkv.mmkv.default.dashboard-widgets': '{"state":{"widgets":[]},"version":2}',
  baseUrl: '"https://bb.example.com/api/v4"',
};

describe('legacy web storage import', () => {
  it('Dispatch: keeps the sign-in, settings and unsent work of the legacy web build', () => {
    const storage = createStorage({ ...LEGACY_DISPATCH, cly_device_id: 'countly', i18nextLng: 'de' });

    expect(importLegacyWebStorage(DISPATCH, storage)).toEqual({ imported: 5, dropped: 1, failed: 0 });
    expect(open(DISPATCH, 'auth-storage', storage).getString('auth-storage')).toBe(LEGACY_DISPATCH['auth-storage:auth-storage']);
    expect(open(DISPATCH, 'security-storage', storage).getString('security-storage')).toBe(LEGACY_DISPATCH['security-storage:security-storage']);
    const main = open(DISPATCH, 'ResgridDispatch', storage);

    expect(main.getJSON('baseUrl')).toBe('https://dispatch.example.com/api/v4');
    expect(main.keys().sort()).toEqual(['SHARED_INSTALLATION', 'baseUrl', 'records-field-storage']);
    // Nothing is left in the legacy format, and keys other code owns stay.
    expect(Object.keys(storage.dump()).filter((key) => !key.includes('\\'))).toEqual(['cly_device_id', 'i18nextLng']);
  });

  it('BigBoard: keeps the sign-in and the board layout, in the un-prefixed layout it still uses', () => {
    const storage = createStorage(LEGACY_BIGBOARD);

    expect(importLegacyWebStorage(BIGBOARD, storage)).toEqual({ imported: 2, dropped: 0, failed: 0 });
    expect(open(BIGBOARD, 'auth-storage', storage).getString('auth-storage')).toBe(LEGACY_BIGBOARD['mmkv.auth-storage.auth-storage']);
    expect(open(BIGBOARD, 'mmkv.default', storage).getString('dashboard-widgets')).toBe(LEGACY_BIGBOARD['mmkv.mmkv.default.dashboard-widgets']);
    expect(open(BIGBOARD, 'ResgridUnit', storage).getJSON('baseUrl')).toBe('https://bb.example.com/api/v4');
    // The wipe owns what was imported.
    expect(storage.getItem(RAW_LAYOUT_LEDGER_KEY)).toContain('auth-storage');
  });

  it('never brings an old sign-in back once Omni has its own data, or after a sign-out', () => {
    const upgradedBefore = createStorage({ ...LEGACY_DISPATCH, 'ResgridDispatch\\baseUrl': '"https://new.example.com/api/v4"' });

    expect(importLegacyWebStorage(DISPATCH, upgradedBefore)).toMatchObject({ imported: 0, failed: 0 });
    expect(upgradedBefore.dump()).toEqual({ 'ResgridDispatch\\baseUrl': '"https://new.example.com/api/v4"' });

    const board = createStorage({ ...LEGACY_BIGBOARD, [RAW_LAYOUT_LEDGER_KEY]: '["baseUrl"]' });

    importLegacyWebStorage(BIGBOARD, board);
    expect(board.dump()).toEqual({ baseUrl: LEGACY_BIGBOARD.baseUrl, [RAW_LAYOUT_LEDGER_KEY]: '["baseUrl"]' });

    const signedOut = createStorage(LEGACY_DISPATCH);

    importLegacyWebStorage(DISPATCH, signedOut);
    open(DISPATCH, 'auth-storage', signedOut).clear();
    open(DISPATCH, 'security-storage', signedOut).clear();
    open(DISPATCH, 'ResgridDispatch', signedOut).clear();
    expect(importLegacyWebStorage(DISPATCH, signedOut)).toEqual({ imported: 0, dropped: 0, failed: 0 });
    expect(signedOut.dump()).toEqual({});
  });

  it('puts a value back when it cannot be written in the new place', () => {
    const storage = createStorage(LEGACY_DISPATCH, (key) => key === 'auth-storage\\auth-storage');

    expect(importLegacyWebStorage(DISPATCH, storage)).toMatchObject({ imported: 4, failed: 1 });
    expect(storage.getItem('auth-storage:auth-storage')).toBe(LEGACY_DISPATCH['auth-storage:auth-storage']);
  });

  it('leaves Responder, Unit and IC alone: their legacy web keys are already where Omni reads them', () => {
    const stored = { 'ResgridUnit\\baseUrl': '"https://unit.example.com"', baseUrl: 'other', 'auth-storage:auth-storage': 'other' };
    const storage = createStorage(stored);

    expect(importLegacyWebStorage(UNIT, storage)).toEqual({ imported: 0, dropped: 0, failed: 0 });
    expect(storage.dump()).toEqual(stored);
  });

  it('runs on the browser storage from the web platform file', () => {
    const storage = createStorage(LEGACY_DISPATCH);
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });

    try {
      importLegacyPlatformStorage(DISPATCH);
    } finally {
      if (original) Object.defineProperty(globalThis, 'localStorage', original);
      else Reflect.deleteProperty(globalThis, 'localStorage');
    }

    expect(storage.getItem('auth-storage\\auth-storage')).toBe(LEGACY_DISPATCH['auth-storage:auth-storage']);
  });
});
