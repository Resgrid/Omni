// The Jest setup must load before @resgrid/ui (gluestack, NativeWind): keep this side-effect import first.
import '../../unit-status/__tests__/test-setup';

import { terminologyStore, useAuthStore } from '@resgrid/auth';
import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant } from '@resgrid/config';
import { type InventoryWriteOutcome, MEMBER_ACCESS_KEY, type RecordUsageInput, useInventoryStore } from '@resgrid/data';
import { useDepartmentConfigStore } from '@resgrid/features/department-config';
import {
  type GetConfigResultData,
  type InventoryAsset,
  InventoryAssetStatus,
  type InventoryIssuance,
  InventoryIssuanceStatus,
  type InventoryIssueInput,
  type InventoryItem,
  type InventoryLocation,
  type InventoryReturnInput,
  InventoryTrackingMode,
} from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';
import { useToastStore } from '@resgrid/ui';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import React from 'react';

import responderManifest from '../../../../../apps/omni/variants/responder/variant.json';
import { hidden } from '../../unit-status/__tests__/test-helpers';
import { RETURN_LOCATIONS_SHOWN } from '../components/inventory-action-sheet';
import { isOutstanding, quantityProblem, remainingQuantity, searchInventory } from '../lib/member';
import { inventoryRoutes } from '../routes';
import InventoryAssetScreen from '../screens/inventory-asset';
import InventoryHomeScreen from '../screens/inventory-home';
import InventoryItemScreen from '../screens/inventory-item';
import InventoryLookupScreen from '../screens/inventory-lookup';

const item = (Id: string, Name: string, overrides: Partial<InventoryItem> = {}): InventoryItem => ({
  Id,
  Revision: 1,
  TrackingMode: InventoryTrackingMode.Bulk,
  Content: JSON.stringify({ Name, Code: `C-${Id}`, Barcode: `0${Id}9`, UnitOfMeasure: 'ea' }),
  ...overrides,
});

const asset = (Id: string, ItemId: string, overrides: Partial<InventoryAsset> = {}): InventoryAsset => ({
  Id,
  ItemId,
  Revision: 2,
  Status: InventoryAssetStatus.InService,
  CurrentLocationId: 'loc-1',
  Content: JSON.stringify({ SerialNumber: `SN-${Id}` }),
  ...overrides,
});

const location = (Id: string, Name: string): InventoryLocation => ({ Id, Revision: 1, LocationType: 1, Content: JSON.stringify({ Name }) });

const issuance = (Id: string, overrides: Partial<InventoryIssuance> = {}): InventoryIssuance => ({
  Id,
  Revision: 4,
  ItemId: 'i2',
  AssetId: 'a1',
  IssuedToUserId: 'user-a',
  LocationId: 'loc-1',
  Quantity: 1,
  ReturnedQuantity: 0,
  Status: InventoryIssuanceStatus.Outstanding,
  IssuedOn: '2026-11-20T10:00:00Z',
  ...overrides,
});

const posted: InventoryWriteOutcome = { ok: true, awaitingWitness: false, result: null };

const store = {
  fetchMemberAccess: jest.fn(async () => null),
  fetchCatalog: jest.fn(async () => undefined),
  fetchMissingCatalog: jest.fn(async () => undefined),
  fetchItem: jest.fn(async () => null),
  fetchStocks: jest.fn(async () => []),
  fetchMyIssuances: jest.fn(async () => undefined),
  recordUsage: jest.fn(async (_input: RecordUsageInput): Promise<InventoryWriteOutcome> => posted),
  returnIssuance: jest.fn(async (_input: InventoryReturnInput): Promise<InventoryWriteOutcome> => posted),
  issue: jest.fn(async (_input: InventoryIssueInput): Promise<InventoryWriteOutcome> => posted),
};

const toasts = () => useToastStore.getState().toasts.map((toast) => `${toast.type}:${toast.message}`);

beforeEach(() => {
  resetActiveVariantForTests();
  setActiveVariant(parseVariantManifest(responderManifest));
  Object.values(store).forEach((fn) => fn.mockClear());
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  terminologyStore.setState({ names: {} });
  useAuthStore.setState({ userId: 'user-a' });
  useToastStore.setState({ toasts: [] });
  useInventoryStore.setState({
    ...store,
    accessByUnit: { [MEMBER_ACCESS_KEY]: { Enabled: true, Migrated: true, CanCount: false, CanIssue: false, CanTransfer: false, UnitLocations: [] } },
    items: [item('i1', 'Nitrile gloves'), item('i2', 'SCBA', { TrackingMode: InventoryTrackingMode.Serialized }), item('i3', 'Morphine', { IsControlledSubstance: true })],
    assets: [asset('a1', 'i2')],
    locations: [location('loc-1', 'Station 1 store'), location('loc-2', 'Engine 1 cab')],
    stocksByItem: { i1: [{ Id: 's1', Revision: 1, ItemId: 'i1', LocationId: 'loc-2', Quantity: 40 }] },
    stocksByLocation: {},
    myIssuances: [issuance('iss-1'), issuance('iss-2', { Status: InventoryIssuanceStatus.Returned })],
    unresolvedWrites: {},
    loading: {},
    errors: {},
    actionError: null,
  });
});

describe('member inventory helpers', () => {
  const data = () => ({ items: useInventoryStore.getState().items, assets: useInventoryStore.getState().assets, locations: useInventoryStore.getState().locations });

  it('finds items by name, code or barcode, assets by serial or item name, locations by name', () => {
    const labels = { item: 'Item', asset: 'Asset', location: 'Place' };

    expect(searchInventory('gloves', data(), labels).map((result) => `${result.kind}:${result.id}`)).toEqual(['item:i1']);
    expect(searchInventory('C-i3', data(), labels).map((result) => result.id)).toEqual(['i3']);
    expect(searchInventory('SN-a1', data(), labels)).toEqual([{ kind: 'asset', id: 'a1', title: 'SCBA', subtitle: 'SN-a1' }]);
    expect(searchInventory('scba', data(), labels).map((result) => `${result.kind}:${result.id}`)).toEqual(['item:i2', 'asset:a1']);
    expect(searchInventory('engine cab', data(), labels).map((result) => `${result.kind}:${result.id}`)).toEqual(['location:loc-2']);
    expect(searchInventory('  ', data(), labels)).toEqual([]);
  });

  it('checks quantities before they are sent (the server checks again)', () => {
    expect(quantityProblem(null)).toBe('missing');
    expect(quantityProblem(0)).toBe('not_positive');
    expect(quantityProblem(1.5, { serialized: true })).toBe('whole_only');
    expect(quantityProblem(5, { max: 4 })).toBe('over');
    expect(quantityProblem(2.5, { max: 40 })).toBeNull();
    expect(remainingQuantity({ Quantity: 3, ReturnedQuantity: 1 })).toBe(2);
    expect(isOutstanding({ Quantity: 3, ReturnedQuantity: 1, Status: InventoryIssuanceStatus.PartiallyReturned })).toBe(true);
    expect(isOutstanding({ Quantity: 3, ReturnedQuantity: 0, Status: InventoryIssuanceStatus.Returned })).toBe(false);
  });

  it('counts an issuance as outstanding only while something is left to return, with or without a status', () => {
    expect(isOutstanding({ Quantity: 1, ReturnedQuantity: 0 })).toBe(true);
    expect(isOutstanding({ Quantity: 1, ReturnedQuantity: 1 })).toBe(false);
    expect(isOutstanding({ Quantity: 2, ReturnedQuantity: 2, Status: InventoryIssuanceStatus.Outstanding })).toBe(false);
  });
  it('builds safe member routes', () => {
    expect(inventoryRoutes.lookup()).toBe('/inventory/lookup');
    expect(inventoryRoutes.item('i1')).toBe('/inventory/item/i1');
    expect(inventoryRoutes.asset('a/1')).toBeNull();
    expect(inventoryRoutes.location('loc-1')).toBe('/inventory/location/loc-1');
  });
});

describe('member inventory screens', () => {
  it('shows the member home (look up, scan, gear issued to them) where the app checks in a person', async () => {
    await render(<InventoryHomeScreen />);
    expect(screen.getByTestId('inventory-member-actions')).toBeTruthy();
    expect(screen.getByTestId('inventory-gear-iss-1')).toBeTruthy();
    expect(screen.queryByTestId('inventory-gear-iss-2')).toBeNull();
    expect(screen.queryByTestId('inventory-no-unit')).toBeNull();
    await waitFor(() => expect(store.fetchMyIssuances).toHaveBeenCalledWith('user-a'));

    await fireEvent.press(screen.getByTestId('inventory-open-scan'));
    expect(router.push).toHaveBeenCalledWith('/scan');
  });

  it('returns gear to a location in a condition, with the issuance revision and one request id', async () => {
    await render(<InventoryHomeScreen />);
    await fireEvent.press(screen.getByTestId('inventory-gear-return-iss-1'));
    await fireEvent.press(screen.getByTestId('inventory-return-location-loc-2', hidden));
    await fireEvent.press(screen.getByTestId(`inventory-return-condition-${InventoryAssetStatus.Damaged}`, hidden));
    await fireEvent.press(screen.getByTestId('inventory-action-submit', hidden));

    await waitFor(() => expect(store.returnIssuance).toHaveBeenCalledTimes(1));
    expect(store.returnIssuance.mock.calls[0][0]).toMatchObject({ RequestId: expect.any(String), IssuanceId: 'iss-1', Revision: 4, ToLocationId: 'loc-2', Quantity: 1, Condition: InventoryAssetStatus.Damaged });
    await waitFor(() => expect(toasts()).toContain('success:inventory.member.return_done'));
  });

  it('looks up equipment from what is kept on the device', async () => {
    await render(<InventoryLookupScreen />);
    await fireEvent.changeText(screen.getByTestId('inventory-lookup-search'), 'gloves');
    await fireEvent.press(screen.getByTestId('inventory-lookup-item-i1'));
    expect(router.push).toHaveBeenCalledWith('/inventory/item/i1');
  });

  it('records usage of a consumable at a location and keeps the request id across a retry', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'i1' });
    store.recordUsage.mockResolvedValueOnce({ ok: false, error: { code: 'forbidden', status: 403, problemType: 'inventory_PermissionRequired', messageKey: 'errors.data.forbidden' } });
    await render(<InventoryItemScreen />);
    await fireEvent.press(screen.getByTestId('inventory-item-use-s1'));
    await fireEvent.changeText(screen.getByTestId('inventory-action-quantity', hidden), '3');
    await fireEvent.press(screen.getByTestId('inventory-action-submit', hidden));

    await waitFor(() => expect(screen.getByTestId('inventory-action-error', hidden)).toHaveTextContent('inventory.errors.PermissionRequired'));
    await fireEvent.press(screen.getByTestId('inventory-action-submit', hidden));
    await waitFor(() => expect(store.recordUsage).toHaveBeenCalledTimes(2));

    const [first, second] = store.recordUsage.mock.calls.map(([input]) => input);
    expect(first).toMatchObject({ itemId: 'i1', locationId: 'loc-2', quantity: 3 });
    expect(second?.requestId).toBe(first?.requestId);
    await waitFor(() => expect(toasts()).toContain('success:inventory.member.usage_done'));
  });

  it('refuses more than is on hand before sending', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'i1' });
    await render(<InventoryItemScreen />);
    await fireEvent.press(screen.getByTestId('inventory-item-use-s1'));
    await fireEvent.changeText(screen.getByTestId('inventory-action-quantity', hidden), '41');

    expect(screen.getByTestId('inventory-action-quantity-problem', hidden)).toHaveTextContent('inventory.member.quantity_over:40');
    expect(screen.getByTestId('inventory-action-submit', hidden)).toBeDisabled();
  });

  it('refuses any quantity where none is on hand', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'i1' });
    useInventoryStore.setState({ stocksByItem: { i1: [{ Id: 's1', Revision: 1, ItemId: 'i1', LocationId: 'loc-2', Quantity: 0 }] } });
    await render(<InventoryItemScreen />);
    await fireEvent.press(screen.getByTestId('inventory-item-use-s1'));

    expect(screen.getByTestId('inventory-action-quantity-problem', hidden)).toHaveTextContent('inventory.member.quantity_over:0');
    expect(screen.getByTestId('inventory-action-submit', hidden)).toBeDisabled();
  });

  it('holds an entry that may have been recorded as it was sent, and frees it once the server answers', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'i1' });
    store.recordUsage
      .mockResolvedValueOnce({ ok: false, error: { code: 'timeout', messageKey: 'errors.data.timeout' } })
      .mockResolvedValueOnce({ ok: false, error: { code: 'forbidden', status: 403, problemType: 'inventory_PermissionRequired', messageKey: 'errors.data.forbidden' } });
    await render(<InventoryItemScreen />);
    await fireEvent.press(screen.getByTestId('inventory-item-use-s1'));
    await fireEvent.changeText(screen.getByTestId('inventory-action-quantity', hidden), '3');
    await fireEvent.press(screen.getByTestId('inventory-action-submit', hidden));

    await waitFor(() => expect(screen.getByTestId('inventory-action-retry-unchanged', hidden)).toHaveTextContent('inventory.member.retry_unchanged'));
    expect(screen.getByTestId('inventory-action-quantity', hidden).props.readOnly).toBe(true);
    expect(screen.getByTestId('inventory-action-note', hidden).props.editable).toBe(false);

    await fireEvent.press(screen.getByTestId('inventory-action-submit', hidden));
    await waitFor(() => expect(store.recordUsage).toHaveBeenCalledTimes(2));
    const [first, second] = store.recordUsage.mock.calls.map(([input]) => input);
    expect(second).toEqual(first);
    await waitFor(() => expect(screen.getByTestId('inventory-action-quantity', hidden).props.readOnly).toBe(false));
    expect(screen.queryByTestId('inventory-action-retry-unchanged', hidden)).toBeNull();
  });

  it('keeps an entry that may have been recorded when the sheet closes, and resends it as it went when the sheet opens again', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'i1' });
    store.recordUsage.mockResolvedValueOnce({ ok: false, error: { code: 'network', messageKey: 'errors.data.network' } });
    await render(<InventoryItemScreen />);
    await fireEvent.press(screen.getByTestId('inventory-item-use-s1'));
    await fireEvent.changeText(screen.getByTestId('inventory-action-quantity', hidden), '3');
    await fireEvent.changeText(screen.getByTestId('inventory-action-note', hidden), 'Patient 2');
    await fireEvent.press(screen.getByTestId('inventory-action-submit', hidden));
    await waitFor(() => expect(screen.getByTestId('inventory-action-retry-unchanged', hidden)).toBeTruthy());

    await fireEvent.press(screen.getByTestId('inventory-action-cancel', hidden));
    expect(screen.queryByTestId('inventory-action-sheet', hidden)).toBeNull();

    // What is on hand may already count the consume that went through: the held entry is still the one sent.
    await act(async () => {
      useInventoryStore.setState({ stocksByItem: { i1: [{ Id: 's1', Revision: 2, ItemId: 'i1', LocationId: 'loc-2', Quantity: 2 }] } });
    });
    await fireEvent.press(screen.getByTestId('inventory-item-use-s1'));
    expect(screen.getByTestId('inventory-action-quantity', hidden).props.value).toBe('3');
    expect(screen.getByTestId('inventory-action-quantity', hidden).props.readOnly).toBe(true);
    expect(screen.getByTestId('inventory-action-note', hidden).props.value).toBe('Patient 2');
    expect(screen.queryByTestId('inventory-action-quantity-problem', hidden)).toBeNull();

    await fireEvent.press(screen.getByTestId('inventory-action-submit', hidden));
    await waitFor(() => expect(store.recordUsage).toHaveBeenCalledTimes(2));
    const [first, second] = store.recordUsage.mock.calls.map(([input]) => input);
    expect(second).toEqual(first);
    await waitFor(() => expect(toasts()).toContain('success:inventory.member.usage_done'));
    expect(useInventoryStore.getState().unresolvedWrites).toEqual({});
  });

  it('holds the entry while it is in flight (the app may stop before the answer), without asking to resend it, and frees it once posted', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'i1' });
    let answer: (outcome: InventoryWriteOutcome) => void = () => undefined;
    store.recordUsage.mockReturnValueOnce(
      new Promise<InventoryWriteOutcome>((settle) => {
        answer = settle;
      })
    );
    await render(<InventoryItemScreen />);
    await fireEvent.press(screen.getByTestId('inventory-item-use-s1'));
    await fireEvent.changeText(screen.getByTestId('inventory-action-quantity', hidden), '3');
    await fireEvent.press(screen.getByTestId('inventory-action-submit', hidden));

    await waitFor(() => expect(store.recordUsage).toHaveBeenCalledTimes(1));
    const sent = store.recordUsage.mock.calls[0][0];
    expect(useInventoryStore.getState().unresolvedWrites).toEqual({ 'usage:i1:loc-2:': { kind: 'usage', input: sent } });
    expect(screen.queryByTestId('inventory-action-retry-unchanged', hidden)).toBeNull();

    await act(async () => answer(posted));
    await waitFor(() => expect(toasts()).toContain('success:inventory.member.usage_done'));
    expect(useInventoryStore.getState().unresolvedWrites).toEqual({});
  });

  it('closes without a word when the session changes while the entry is in flight, leaving nothing held for the next one', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'i1' });
    let answer: (outcome: InventoryWriteOutcome) => void = () => undefined;
    store.recordUsage.mockReturnValueOnce(
      new Promise<InventoryWriteOutcome>((settle) => {
        answer = settle;
      })
    );
    await render(<InventoryItemScreen />);
    await fireEvent.press(screen.getByTestId('inventory-item-use-s1'));
    await fireEvent.press(screen.getByTestId('inventory-action-submit', hidden));
    await waitFor(() => expect(store.recordUsage).toHaveBeenCalledTimes(1));

    await act(async () => {
      await defaultResetRegistry.getStoreResets().get('data.inventory')?.('department-switch');
    });
    await act(async () => answer({ ok: false, error: { code: 'network', messageKey: 'errors.data.network' } }));

    await waitFor(() => expect(screen.queryByTestId('inventory-action-sheet', hidden)).toBeNull());
    expect(useInventoryStore.getState().unresolvedWrites).toEqual({});
    expect(toasts()).toEqual([]);
  });

  it('resends a held return with the revision it went with, after the gear list refreshed', async () => {
    store.returnIssuance.mockResolvedValueOnce({ ok: false, error: { code: 'server', status: 500, messageKey: 'errors.data.server' } });
    await render(<InventoryHomeScreen />);
    await fireEvent.press(screen.getByTestId('inventory-gear-return-iss-1'));
    await fireEvent.press(screen.getByTestId('inventory-return-location-loc-2', hidden));
    await fireEvent.press(screen.getByTestId('inventory-action-submit', hidden));
    await waitFor(() => expect(screen.getByTestId('inventory-action-retry-unchanged', hidden)).toBeTruthy());
    await fireEvent.press(screen.getByTestId('inventory-action-cancel', hidden));

    await act(async () => {
      useInventoryStore.setState({ myIssuances: [issuance('iss-1', { Revision: 5 })] });
    });
    await fireEvent.press(screen.getByTestId('inventory-gear-return-iss-1'));
    expect(screen.getByTestId('inventory-return-location-loc-2', hidden).props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByTestId('inventory-action-submit', hidden));

    await waitFor(() => expect(store.returnIssuance).toHaveBeenCalledTimes(2));
    const [first, second] = store.returnIssuance.mock.calls.map(([input]) => input);
    expect(second).toEqual(first);
    expect(second).toMatchObject({ Revision: 4, ToLocationId: 'loc-2' });
  });

  it('keeps an open return as entered when the locations list refreshes, and defaults to where the gear came from', async () => {
    await render(<InventoryHomeScreen />);
    await fireEvent.press(screen.getByTestId('inventory-gear-return-iss-1'));
    expect(screen.getByTestId('inventory-return-location-loc-1', hidden).props.accessibilityState).toMatchObject({ checked: true });

    await fireEvent.press(screen.getByTestId('inventory-return-location-loc-2', hidden));
    await fireEvent.changeText(screen.getByTestId('inventory-action-note', hidden), 'Strap frayed');
    await act(async () => {
      useInventoryStore.setState({ locations: [location('loc-1', 'Station 1 store'), location('loc-2', 'Engine 1 cab'), location('loc-3', 'Rescue 2')] });
    });
    await fireEvent.press(screen.getByTestId('inventory-action-submit', hidden));

    await waitFor(() => expect(store.returnIssuance).toHaveBeenCalledTimes(1));
    expect(store.returnIssuance.mock.calls[0][0]).toMatchObject({ ToLocationId: 'loc-2', Note: 'Strap frayed' });
  });

  it('returns to the first location when the issuance names none, once the locations arrive', async () => {
    useInventoryStore.setState({ locations: [], myIssuances: [issuance('iss-3', { LocationId: null })] });
    await render(<InventoryHomeScreen />);
    await fireEvent.press(screen.getByTestId('inventory-gear-return-iss-3'));
    expect(screen.getByTestId('inventory-action-submit', hidden)).toBeDisabled();

    await act(async () => {
      useInventoryStore.setState({ locations: [location('loc-9', 'Station 9')] });
    });
    expect(screen.getByTestId('inventory-return-location-loc-9', hidden).props.accessibilityState).toMatchObject({ checked: true });
  });

  it('reaches every return destination by search when there are more than the sheet lists', async () => {
    const many = Array.from({ length: RETURN_LOCATIONS_SHOWN + 5 }, (_, index) => location(`many-${index}`, `Locker ${String(index).padStart(2, '0')}`));
    useInventoryStore.setState({ locations: many, myIssuances: [issuance('iss-1', { LocationId: 'many-0' })] });
    await render(<InventoryHomeScreen />);
    await fireEvent.press(screen.getByTestId('inventory-gear-return-iss-1'));
    expect(screen.queryByTestId(`inventory-return-location-many-${RETURN_LOCATIONS_SHOWN + 4}`, hidden)).toBeNull();
    expect(screen.getByTestId('inventory-return-location-more', hidden)).toHaveTextContent('inventory.member.return_more:5');

    await fireEvent.changeText(screen.getByTestId('inventory-return-location-search', hidden), `Locker ${RETURN_LOCATIONS_SHOWN + 4}`);
    await fireEvent.press(screen.getByTestId(`inventory-return-location-many-${RETURN_LOCATIONS_SHOWN + 4}`, hidden));
    await fireEvent.press(screen.getByTestId('inventory-action-submit', hidden));

    await waitFor(() => expect(store.returnIssuance).toHaveBeenCalledTimes(1));
    expect(store.returnIssuance.mock.calls[0][0]).toMatchObject({ ToLocationId: `many-${RETURN_LOCATIONS_SHOWN + 4}` });
  });

  it('says the gear list could not load instead of that nothing is issued', async () => {
    useInventoryStore.setState({ myIssuances: [], errors: { issuances: { code: 'network', messageKey: 'errors.data.network' } } });
    await render(<InventoryHomeScreen />);
    expect(screen.getByTestId('inventory-gear-error')).toHaveTextContent('inventory.errors.retry');
    expect(screen.queryByTestId('inventory-no-gear')).toBeNull();

    await act(async () => {
      useInventoryStore.setState({ errors: {}, fetchedAt: { issuances: 1 } });
    });
    expect(screen.getByTestId('inventory-no-gear')).toHaveTextContent('inventory.member.no_gear');
  });

  it('shows the calendar day an asset expires, not the evening before in the department’s zone', async () => {
    // SAFETY: the screen reads only TimeZoneId from the department config.
    useDepartmentConfigStore.setState({ config: { TimeZoneId: 'America/Los_Angeles' } as GetConfigResultData });
    useInventoryStore.setState({ assets: [{ ...asset('a1', 'i2'), ExpiresOn: '2026-12-01T00:00:00Z' }], fetchAsset: jest.fn(async () => null) });
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'a1' });
    await render(<InventoryAssetScreen />);
    await waitFor(() => expect(screen.getByText(/inventory\.member\.expires.*Dec 1, 2026/)).toBeTruthy());
    useDepartmentConfigStore.setState({ config: null });
  });

  it('asks for the catalog lists each screen shows, read again when one is missing', async () => {
    await render(<InventoryHomeScreen />);
    await waitFor(() => expect(store.fetchMissingCatalog).toHaveBeenCalledWith(['items', 'assets', 'locations']));
    expect(store.fetchCatalog).not.toHaveBeenCalled();
  });
});
