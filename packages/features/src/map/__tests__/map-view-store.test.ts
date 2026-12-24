import '../../calls/__tests__/test-setup';

import { setDataStorage } from '@resgrid/data';
import { createMemoryKvBackend, defaultResetRegistry, DurableKv } from '@resgrid/offline';

import { MAP_VIEW_STORE_NAME, useMapViewStore } from '../hooks/use-map-view-store';

const storageWith = async (seed: Record<string, string> = {}) => {
  const kv = new DurableKv(createMemoryKvBackend(`map-view-${Math.random()}`));

  Object.entries(seed).forEach(([key, value]) => kv.set(key, value));
  await setDataStorage(kv);

  return kv;
};

describe('useMapViewStore on the device', () => {
  beforeEach(() => useMapViewStore.getState().reset());

  afterEach(async () => {
    await setDataStorage(null);
  });

  it('remembers what was switched off, but not that external resources were shown', async () => {
    const kv = await storageWith();
    const store = useMapViewStore.getState();
    store.toggleKind('hydrant');
    store.togglePoiType('poi:9');
    store.setLayer('county', false);
    store.setFacilityLevel('indoor:bldg-a', 'floor-2');
    store.toggleShowExternal();

    expect(JSON.parse(kv.getString(MAP_VIEW_STORE_NAME) ?? '{}').state).toEqual({
      hiddenKinds: { hydrant: true },
      hiddenPoiTypes: { 'poi:9': true },
      layerToggles: { county: false },
      facilityMaps: { 'indoor:bldg-a': 'floor-2' },
    });
    expect(defaultResetRegistry.getPreservedKeys('any')).toContain(MAP_VIEW_STORE_NAME);
  });

  it('opens with the stored choices, dropping only the parts it cannot read', async () => {
    const state = { hiddenKinds: { hydrant: true }, hiddenPoiTypes: 'all', layerToggles: { county: false }, facilityMaps: { 'custom:site': null } };
    await storageWith({ [MAP_VIEW_STORE_NAME]: JSON.stringify({ state, version: 0 }) });

    expect(useMapViewStore.getState()).toMatchObject({ hiddenKinds: { hydrant: true }, hiddenPoiTypes: {}, showExternal: false, layerToggles: { county: false }, facilityMaps: { 'custom:site': null } });
  });
});
