import './test-setup';

import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant } from '@resgrid/config';
import { useCallDetailStore, useCallsStore, useUnitRolesStore, useUnitsStore, useUnitStatusStore } from '@resgrid/data';
import { NavigationHandoffProvider } from '@resgrid/features/contacts';
import { navigateInAppTo, takePointNavigationRequest } from '@resgrid/features/navigation/routes';
import { ActionBaseTypes, StatusProvider } from '@resgrid/features/status';
import { CallResultData, type StatusesResultData, UnitResultData, UnitTypeStatusResultData } from '@resgrid/models';
import { useToastStore } from '@resgrid/ui';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import React from 'react';

import responderManifest from '../../../../../apps/omni/variants/responder/variant.json';
import { ActiveCallCard } from '../components/active-call-card';
import { SetActiveCallButton } from '../components/set-active-call-button';
import { activateUnitVariant, hidden } from './test-helpers';

const makeCall = (CallId: string, overrides: Partial<CallResultData> = {}): CallResultData =>
  Object.assign(new CallResultData(), {
    CallId,
    Priority: 1,
    Name: `Call ${CallId}`,
    Nature: '<p>Smoke showing</p>',
    Address: `${CallId} Main St`,
    Number: `C-${CallId}`,
    State: 0,
    Type: 'Fire',
    LoggedOnUtc: '2026-11-01T10:00:00Z',
    Latitude: '39.5',
    Longitude: '-119.8',
    ...overrides,
  });

const option = (Id: number, Text: string, extra: Partial<StatusesResultData> = {}): StatusesResultData => ({
  Id,
  Type: 0,
  StateId: 0,
  Text,
  BColor: '#22c55e',
  Color: '#ffffff',
  Gps: false,
  Note: 0,
  Detail: 0,
  ...extra,
});

const saveUnitStatus = jest.fn(async () => ({ outcome: 'sent' as const, id: 'evt-1' }));

const navigateTo = jest.fn(async () => true);

beforeEach(() => {
  activateUnitVariant();
  saveUnitStatus.mockClear();
  useToastStore.getState().clearToasts();
  useCallsStore.setState({ calls: [makeCall('7'), makeCall('8', { Name: 'Medical' })], callPriorities: [], loading: {}, errors: {}, fetchCalls: jest.fn(async () => undefined) });
  useCallDetailStore.setState({
    details: {},
    queuedNotes: {},
    queuedFiles: {},
    loading: {},
    errors: {},
    fetchCallDetail: jest.fn(async () => undefined),
    fetchCallNotes: jest.fn(async () => undefined),
  });
  useUnitsStore.setState({
    units: [Object.assign(new UnitResultData(), { UnitId: 'u1', Name: 'Engine 1', Type: 'Engine', CustomStatusSetId: '5' })],
    unitInfos: [],
    unitTypeStatuses: [
      Object.assign(new UnitTypeStatusResultData(), {
        UnitType: 'Engine',
        StatusId: '5',
        Statuses: [option(30, 'In Quarters', { BaseType: ActionBaseTypes.InQuarters }), option(31, 'Responding', { BaseType: ActionBaseTypes.Responding, Detail: 3, Note: 1 })],
      }),
    ],
    fetchUnits: jest.fn(async () => undefined),
  });
  useUnitStatusStore.setState({
    currentStatusByUnit: {},
    queuedStatuses: {},
    destinationsByUnit: { u1: { calls: [], stations: [], pois: [], poiTypes: [], statuses: [], fetchedAt: Date.now() } },
    fetchCurrentStatus: jest.fn(async () => undefined),
    fetchDestinationData: jest.fn(async () => undefined),
    saveUnitStatus,
  });
  useUnitRolesStore.setState({ assignmentsByUnit: { u1: [] } });
});

describe('ActiveCallCard', () => {
  const renderCard = async (props: { activeCallId: string | null; onSelectCall?: (callId: string) => void }) => {
    const onNavigate = jest.fn();
    await render(
      <NavigationHandoffProvider value={{ navigateTo }}>
        <ActiveCallCard activeCallId={props.activeCallId} onSelectCall={props.onSelectCall} onNavigate={onNavigate} />
      </NavigationHandoffProvider>
    );

    return { onNavigate };
  };

  it('opens the call summary when the active call is tapped, and the full detail from there', async () => {
    const { onNavigate } = await renderCard({ activeCallId: '7', onSelectCall: jest.fn() });

    await fireEvent.press(screen.getByTestId('unit-active-call-trigger'));
    expect(screen.getByTestId('unit-active-call-summary-summary', hidden)).toBeTruthy();
    expect(screen.queryByTestId('active-call-sheet-call-8', hidden)).toBeNull();
    expect(useCallDetailStore.getState().fetchCallDetail).toHaveBeenCalledWith('7');

    await fireEvent.press(screen.getByTestId('unit-active-call-summary-details', hidden));
    expect(router.push).toHaveBeenCalledWith('/call/7');
    expect(onNavigate).toHaveBeenCalled();
  });

  it('describes what the tap does: the summary for a call, the picker without one', async () => {
    await renderCard({ activeCallId: '7', onSelectCall: jest.fn() });
    expect(screen.getByTestId('unit-active-call-trigger').props.accessibilityHint).toBe('calls.call_summary_hint');
  });

  it('changes the active call from a button of its own', async () => {
    const onSelectCall = jest.fn();
    await renderCard({ activeCallId: '7', onSelectCall });

    await fireEvent.press(screen.getByTestId('unit-active-call-change'));
    await waitFor(() => expect(screen.getByTestId('active-call-sheet-call-8', hidden)).toBeTruthy());
    await fireEvent.press(screen.getByTestId('active-call-sheet-call-8', hidden));
    expect(onSelectCall).toHaveBeenCalledWith('8');
  });

  it('has no change button where the shell cannot change the active call', async () => {
    await renderCard({ activeCallId: '7' });
    expect(screen.queryByTestId('unit-active-call-change')).toBeNull();
  });
});

describe('ActiveCallCard: releasing the crew’s own unit ("we were stood down")', () => {
  const releaseFromCall = jest.fn(async () => ({ releasedOn: '2026-11-16T10:32:00Z', statusApplied: true }));
  const fetchCallDispatches = jest.fn(async () => undefined);

  const renderWithUnit = async (dispatches: { Id: string; Type: string; Name: string }[], onClearCall = jest.fn()) => {
    // SAFETY: dispatch rows with only the fields the card reads.
    useCallsStore.setState({ callDispatches: { '7': dispatches as never }, fetchCallDispatches });

    const { unmount } = await render(
      <NavigationHandoffProvider value={{ navigateTo }}>
        <StatusProvider activeUnitId="u1" activeCallId="7">
          <ActiveCallCard activeCallId="7" onClearCall={onClearCall} />
        </StatusProvider>
      </NavigationHandoffProvider>
    );

    return { onClearCall, unmount };
  };

  beforeEach(() => {
    releaseFromCall.mockClear();
    fetchCallDispatches.mockClear();
    useCallDetailStore.setState({ releaseFromCall });
    useUnitsStore.setState({ fetchUnitInfos: jest.fn(async () => undefined) });
  });

  it('releases the active unit from its call after confirming, then clears the active call', async () => {
    const { onClearCall } = await renderWithUnit([{ Id: 'u1', Type: 'Unit', Name: 'Engine 1' }]);
    // Read now, not from a copy cached before the unit was dispatched.
    expect(fetchCallDispatches).toHaveBeenCalledWith(['7'], { bypassCache: true });

    await fireEvent.press(screen.getByTestId('unit-active-call-release'));
    expect(screen.getByText('calls.release.title:Engine 1,C-7', hidden)).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('unit-active-call-release-dialog-confirm', hidden)));

    expect(releaseFromCall).toHaveBeenCalledWith({ kind: 'unit', callId: '7', resourceId: 'u1', notify: true });
    expect(onClearCall).toHaveBeenCalled();
    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ type: 'success', message: 'calls.release.unit_success:Engine 1' });
  });

  it('keeps a call the crew picked while the release was still being read back', async () => {
    const pendingReads: (() => void)[] = [];

    const slowRead = jest.fn(
      () =>
        new Promise<undefined>((resolve) => {
          pendingReads.push(() => resolve(undefined));
        })
    );

    // SAFETY: dispatch rows with only the fields the card reads.
    useCallsStore.setState({ callDispatches: { '7': [{ Id: 'u1', Type: 'Unit', Name: 'Engine 1' }] as never }, fetchCallDispatches: slowRead });
    const onClearCall = jest.fn();

    const card = (activeCallId: string) => (
      <NavigationHandoffProvider value={{ navigateTo }}>
        <StatusProvider activeUnitId="u1" activeCallId={activeCallId}>
          <ActiveCallCard activeCallId={activeCallId} onClearCall={onClearCall} />
        </StatusProvider>
      </NavigationHandoffProvider>
    );

    const { rerender } = await render(card('7'));

    await fireEvent.press(screen.getByTestId('unit-active-call-release'));
    await act(async () => fireEvent.press(screen.getByTestId('unit-active-call-release-dialog-confirm', hidden)));
    expect(releaseFromCall).toHaveBeenCalled();

    // The crew picks call 8 before the release's read-back settles.
    await rerender(card('8'));
    await act(async () => pendingReads.forEach((finish) => finish()));

    expect(onClearCall).not.toHaveBeenCalled();
  });

  it('reads the newer of the call list’s and the call detail’s dispatches, so an older empty list does not hide Release', async () => {
    useCallsStore.setState({ callDispatchesFetchedAt: { '7': 100 } });
    // SAFETY: a detail record with only the dispatches and read time the card reads, and the notes list every record has.
    useCallDetailStore.setState({ details: { '7': { extraData: { Dispatches: [{ Id: 'u1', Type: 'Unit', Name: 'Engine 1' }] }, notes: [], fetchedAt: 200 } as never } });
    const { unmount } = await renderWithUnit([]);

    expect(screen.getByTestId('unit-active-call-release')).toBeTruthy();
    await unmount();

    // The unit stood down: the newer empty list wins over the older detail.
    useCallsStore.setState({ callDispatchesFetchedAt: { '7': 300 } });
    await renderWithUnit([]);
    expect(screen.queryByTestId('unit-active-call-release')).toBeNull();
    useCallDetailStore.setState({ details: {} });
  });

  it('is offered only while the unit is dispatched to the call, and only where the app releases its own unit', async () => {
    const { unmount } = await renderWithUnit([{ Id: 'u2', Type: 'Unit', Name: 'Engine 2' }]);
    expect(screen.queryByTestId('unit-active-call-release')).toBeNull();
    await unmount();

    resetActiveVariantForTests();
    setActiveVariant(parseVariantManifest(responderManifest));
    await renderWithUnit([{ Id: 'u1', Type: 'Unit', Name: 'Engine 1' }]);
    expect(screen.queryByTestId('unit-active-call-release')).toBeNull();
  });
});

describe('SetActiveCallButton', () => {
  const renderButton = async (call: CallResultData, context: { activeUnitId?: string | null; activeCallId?: string | null; onActiveCallChange?: (callId: string) => void } = {}) => {
    const onActiveCallChange = 'onActiveCallChange' in context ? context.onActiveCallChange : jest.fn();
    await render(
      <StatusProvider activeUnitId={context.activeUnitId === undefined ? 'u1' : context.activeUnitId} activeCallId={context.activeCallId ?? '7'} onActiveCallChange={onActiveCallChange}>
        <SetActiveCallButton call={call} />
      </StatusProvider>
    );

    return { onActiveCallChange };
  };

  it('makes the call active, then asks for the status and a note — not a destination — and saves them for the call', async () => {
    const { onActiveCallChange } = await renderButton(makeCall('8', { Name: 'Medical' }));

    await fireEvent.press(screen.getByTestId('call-detail-set-active'));
    expect(onActiveCallChange).toHaveBeenCalledWith('8');
    expect(useToastStore.getState().toasts[0]).toEqual(expect.objectContaining({ type: 'success', message: 'call_detail.set_active_success' }));

    expect(screen.getByTestId('unit-status-sheet-summary', hidden)).toHaveTextContent('status.selected_destination: #C-8 Medical');
    await fireEvent.press(screen.getByTestId('status-option-31', hidden));
    await fireEvent.press(screen.getByTestId('unit-status-sheet-next', hidden));
    expect(screen.queryByTestId('status-destination-none', hidden)).toBeNull();
    await fireEvent.changeText(screen.getByTestId('unit-status-sheet-note-input', hidden), 'En route from quarters');
    await fireEvent.press(screen.getByTestId('unit-status-sheet-submit', hidden));

    await waitFor(() => expect(saveUnitStatus).toHaveBeenCalledWith(expect.objectContaining({ unitId: 'u1', statusType: '31', note: 'En route from quarters', respondingTo: '8', respondingToType: 2 })));
  });

  it('is not offered for the active call, a closed call, without an active unit or where the shell cannot set the call', async () => {
    await renderButton(makeCall('7'));
    expect(screen.queryByTestId('call-detail-set-active')).toBeNull();

    await renderButton(makeCall('8', { State: 1 }));
    expect(screen.queryByTestId('call-detail-set-active')).toBeNull();

    await renderButton(makeCall('8'), { activeUnitId: null });
    expect(screen.queryByTestId('call-detail-set-active')).toBeNull();

    await renderButton(makeCall('8'), { onActiveCallChange: undefined });
    expect(screen.queryByTestId('call-detail-set-active')).toBeNull();
  });

  it('is Unit only: an app whose status is the member’s own has no active call to set', async () => {
    resetActiveVariantForTests();
    setActiveVariant(parseVariantManifest(responderManifest));
    await renderButton(makeCall('8'));
    expect(screen.queryByTestId('call-detail-set-active')).toBeNull();
    expect(screen.queryByTestId('unit-status-sheet', hidden)).toBeNull();
  });
});

describe('ActiveCallCard: directions to a free destination (Core M0322)', () => {
  it('hands the call’s free destination point to the navigation hand-off, in-app as a point', async () => {
    navigateTo.mockClear();
    useCallsStore.setState({
      calls: [makeCall('7', { DestinationPoiId: null, DestinationName: '', DestinationAddress: '12 Harbour Rd', DestinationLatitude: 51.05, DestinationLongitude: 3.72, DestinationGeolocation: '51.05,3.72' })],
    });
    await render(
      <NavigationHandoffProvider value={{ navigateTo }}>
        <ActiveCallCard activeCallId="7" />
      </NavigationHandoffProvider>
    );

    await fireEvent.press(screen.getByTestId('unit-active-call-destination'));
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith({ latitude: 51.05, longitude: 3.72, label: '12 Harbour Rd' }));

    // The shell's in-app hand-off routes a target without a call id to the point (`/navigate`, handed over in memory).
    const navigator = { push: jest.fn() };
    navigateInAppTo(navigator, { latitude: 51.05, longitude: 3.72, label: '12 Harbour Rd' });
    expect(navigator.push).toHaveBeenCalledWith('/navigate');
    expect(takePointNavigationRequest()).toEqual({ latitude: 51.05, longitude: 3.72, name: '12 Harbour Rd' });
  });

  it('reads the free destination’s "lat,lon" when the point fields are empty', async () => {
    navigateTo.mockClear();
    useCallsStore.setState({
      calls: [makeCall('7', { DestinationPoiId: null, DestinationName: '', DestinationAddress: '', DestinationLatitude: null, DestinationLongitude: null, DestinationGeolocation: '51.05,3.72' })],
    });
    await render(
      <NavigationHandoffProvider value={{ navigateTo }}>
        <ActiveCallCard activeCallId="7" />
      </NavigationHandoffProvider>
    );

    await fireEvent.press(screen.getByTestId('unit-active-call-destination'));
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith(expect.objectContaining({ latitude: 51.05, longitude: 3.72 })));
  });
});
