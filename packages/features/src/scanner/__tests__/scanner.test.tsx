// The Jest setup must load before @resgrid/ui (gluestack, NativeWind): keep this side-effect import first.
import '../../status/__tests__/test-setup';

import { lookUpLabel, useFireProtectionStore } from '@resgrid/data';
import { FireWatchObservation, type FireWatchView, type LabelResolution, LabelTargetType } from '@resgrid/models';
import { useToastStore } from '@resgrid/ui';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import React from 'react';

import { labelAction, type LabelTargetRoutes, registerLabelTargetRoutes } from '../lib/label-targets';
import { scannerRoutes } from '../routes';
import ScanScreen from '../screens/scan';

jest.mock('expo-camera', () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true, canAskAgain: true }, jest.fn()] }));

jest.mock('@resgrid/data', () => ({ ...jest.requireActual('@resgrid/data'), lookUpLabel: jest.fn() }));

const label = (overrides: Partial<LabelResolution> = {}): LabelResolution => ({ Code: '7K3M9QXA2B', TargetType: LabelTargetType.InventoryAsset, TargetId: 'asset-1', Caption: 'SCBA 12', Retired: false, ...overrides });

const routes: LabelTargetRoutes = {
  inventoryAsset: (id) => `/inventory/asset/${id}`,
  inventoryLocation: (id) => `/inventory/location/${id}`,
  unit: (id) => `/units/${id}`,
  checklistDefinition: (id) => `/checklists?definitionId=${id}`,
  fireWatch: (id) => `/fire-watches/${id}`,
};

const watchView = (): FireWatchView => ({
  Watch: {
    Id: 'w1',
    Title: 'Bay 3',
    Kind: 1,
    Source: 1,
    State: 1,
    StartedOn: '2026-11-28T11:00:00',
    RoundIntervalMinutes: 15,
    GraceMinutes: 5,
    StepMinutes: 5,
    EscalationStep: 0,
    Rounds: 0,
    MissedRounds: 0,
    RequireScan: true,
    Revision: 1,
  },
  Watchers: [],
  Checkpoints: [
    { Id: 'cp1', Sequence: 1, Name: 'North door', LabelId: 'l1' },
    { Id: 'cp2', Sequence: 2, Name: 'Dock', LabelId: 'l2' },
  ],
  Rounds: [],
  Events: [],
  CanManage: false,
  IsWatcher: true,
  HasPendingAssignment: false,
  CanRecord: true,
  CanClose: false,
  Overdue: false,
  Names: {},
  LabelCodes: { l1: '7K3M9QXA2B', l2: 'AB1C2D3E4F' },
});

describe('labelAction', () => {
  it('opens assets, locations, units and checklists through the app’s routes', () => {
    expect(labelAction(label(), null, routes)).toEqual({ kind: 'open', path: '/inventory/asset/asset-1' });
    expect(labelAction(label({ TargetType: LabelTargetType.InventoryLocation, TargetId: 'loc-1' }), null, routes)).toEqual({ kind: 'open', path: '/inventory/location/loc-1' });
    expect(labelAction(label({ TargetType: LabelTargetType.Unit, TargetId: '12' }), null, routes)).toEqual({ kind: 'open', path: '/units/12' });
    expect(labelAction(label({ TargetType: LabelTargetType.ChecklistDefinition, TargetId: 'def-1' }), null, routes)).toEqual({ kind: 'open', path: '/checklists?definitionId=def-1' });
  });

  it('adds a checkpoint label to the round in progress, otherwise shows its caption', () => {
    const checkpoint = label({ TargetType: LabelTargetType.FireWatchCheckpoint, TargetId: 'cp1', Caption: 'North door' });

    expect(labelAction(checkpoint, { watchId: 'w1', codes: new Set(['7K3M9QXA2B']) }, routes)).toEqual({ kind: 'round', watchId: 'w1', code: '7K3M9QXA2B' });
    expect(labelAction(checkpoint, { watchId: 'w9', codes: new Set(['OTHERCODE1']) }, routes)).toEqual({ kind: 'caption', caption: 'North door', reason: 'checkpoint' });
    expect(labelAction(checkpoint, null, routes)).toEqual({ kind: 'caption', caption: 'North door', reason: 'checkpoint' });
  });

  it('says what a label is when the app has no screen for it, and when it is retired', () => {
    expect(labelAction(label({ TargetType: LabelTargetType.Unit }), null, { ...routes, unit: () => null })).toEqual({ kind: 'caption', caption: 'SCBA 12', reason: 'no_screen' });
    expect(labelAction(label({ TargetType: LabelTargetType.Station }), null, routes)).toEqual({ kind: 'caption', caption: 'SCBA 12', reason: 'no_screen' });
    expect(labelAction(label({ Retired: true }), null, routes)).toEqual({ kind: 'retired', caption: 'SCBA 12' });
  });

  it('builds the scanner route, with the watch whose round it scans', () => {
    expect(scannerRoutes.scan()).toBe('/scan');
    expect(scannerRoutes.scan('w1')).toBe('/scan?watchId=w1');
    expect(scannerRoutes.scan('a/b')).toBeNull();
  });
});

describe('ScanScreen', () => {
  let unregister: () => void;

  beforeEach(() => {
    unregister = registerLabelTargetRoutes(routes);
    jest.mocked(lookUpLabel).mockReset();
    jest.mocked(useLocalSearchParams).mockReturnValue({});
    useToastStore.setState({ toasts: [] });
    useFireProtectionStore.setState({ watchesById: { w1: watchView() }, roundDrafts: {}, activeRoundWatchId: null });
  });

  afterEach(() => unregister());

  const typeCode = async (code: string) => {
    await fireEvent.changeText(screen.getByTestId('scan-manual-input'), code);
    await fireEvent.press(screen.getByTestId('scan-manual-submit'));
  };

  it('resolves a typed code and opens the asset it labels', async () => {
    jest.mocked(lookUpLabel).mockResolvedValue({ kind: 'found', label: label() });
    await render(<ScanScreen />);
    await typeCode('https://resgrid.example/r/7k3m-9qxa-2b');

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/inventory/asset/asset-1'));
    expect(lookUpLabel).toHaveBeenCalledWith('7K3M9QXA2B');
  });

  it('opens nothing when the lookup answers after the scanner was left', async () => {
    let answer: (value: Awaited<ReturnType<typeof lookUpLabel>>) => void = () => undefined;
    jest.mocked(lookUpLabel).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    jest.mocked(router.replace).mockClear();
    const { unmount } = await render(<ScanScreen />);
    await typeCode('7K3M9QXA2B');
    await waitFor(() => expect(lookUpLabel).toHaveBeenCalledWith('7K3M9QXA2B'));

    await unmount();
    answer({ kind: 'found', label: label() });
    await new Promise((resolve) => setImmediate(resolve));

    expect(router.replace).not.toHaveBeenCalled();
  });

  it('opens nothing when the lookup answers while another screen is open over the scanner, and stays usable', async () => {
    let answer: (value: Awaited<ReturnType<typeof lookUpLabel>>) => void = () => undefined;
    jest.mocked(lookUpLabel).mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    jest.mocked(router.replace).mockClear();
    const { rerender } = await render(<ScanScreen />);
    await typeCode('7K3M9QXA2B');
    await waitFor(() => expect(lookUpLabel).toHaveBeenCalledWith('7K3M9QXA2B'));

    // A notification tap pushes a screen over the scanner while the lookup is out.
    jest.mocked(useIsFocused).mockReturnValue(false);
    await rerender(<ScanScreen />);
    answer({ kind: 'found', label: label() });
    await new Promise((resolve) => setImmediate(resolve));
    expect(router.replace).not.toHaveBeenCalled();

    // Back on the scanner, the next scan opens its label.
    jest.mocked(useIsFocused).mockReturnValue(true);
    await rerender(<ScanScreen />);
    jest.mocked(lookUpLabel).mockResolvedValueOnce({ kind: 'found', label: label() });
    await typeCode('7K3M9QXA2B');
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/inventory/asset/asset-1'));
  });

  it('says so for text that is not a Resgrid label, without asking the server', async () => {
    await render(<ScanScreen />);
    await typeCode('0123456789012');

    expect(screen.getByTestId('scan-result-not_label')).toBeTruthy();
    expect(lookUpLabel).not.toHaveBeenCalled();
  });

  it('reports retired, unknown and offline lookups', async () => {
    await render(<ScanScreen />);
    jest.mocked(lookUpLabel).mockResolvedValueOnce({ kind: 'found', label: label({ Retired: true }) });
    await typeCode('7K3M9QXA2B');
    await waitFor(() => expect(screen.getByTestId('scan-result-retired')).toBeTruthy());
    expect(screen.getByTestId('scan-result-caption')).toHaveTextContent('SCBA 12');

    jest.mocked(lookUpLabel).mockResolvedValueOnce({ kind: 'not_found' });
    await typeCode('7K3M9QXA2B');
    await waitFor(() => expect(screen.getByTestId('scan-result-not_found')).toBeTruthy());

    jest.mocked(lookUpLabel).mockResolvedValueOnce({ kind: 'offline', error: { code: 'network', messageKey: 'errors.data.network' } });
    await typeCode('7K3M9QXA2B');
    await waitFor(() => expect(screen.getByTestId('scan-result-offline')).toBeTruthy());
  });

  it('in round mode, adds the watch’s checkpoint codes to the round on the device (offline), once each', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ watchId: 'w1' });
    await render(<ScanScreen />);
    await typeCode('7k3m-9qxa-2b');
    await typeCode('7K3M9QXA2B');
    await typeCode('ZZZZZZZZZZ');

    expect(lookUpLabel).not.toHaveBeenCalled();
    expect(useFireProtectionStore.getState().roundDrafts.w1).toEqual({ scannedCodes: ['7K3M9QXA2B'], confirmedCheckpointIds: [], observation: FireWatchObservation.AllClear });
    expect(useToastStore.getState().toasts.map((toast) => toast.type)).toEqual(['success', 'info']);
    expect(screen.getByTestId('scan-result-not_on_watch')).toBeTruthy();
    expect(screen.getByTestId('scan-round-progress')).toHaveTextContent(/scanner.round_progress:1,2/);
  });

  it('adds a checkpoint of the round open on the watch screen and goes back to the watch', async () => {
    useFireProtectionStore.setState({ activeRoundWatchId: 'w1' });
    await render(<ScanScreen />);
    await typeCode('AB1C2D3E4F');

    expect(lookUpLabel).not.toHaveBeenCalled();
    expect(useFireProtectionStore.getState().roundDrafts.w1?.scannedCodes).toEqual(['AB1C2D3E4F']);
    expect(router.replace).toHaveBeenCalledWith('/fire-watches/w1');
  });
});
