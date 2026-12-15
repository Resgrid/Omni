// The Jest setup must load before @resgrid/ui (gluestack, NativeWind): keep this side-effect import first.
import '../../status/__tests__/test-setup';

import { useNetInfo } from '@react-native-community/netinfo';
import { featureFlagsStore } from '@resgrid/auth';
import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant } from '@resgrid/config';
import { type DataError, type ShiftBoardOutcome, useShiftBoardStore } from '@resgrid/data';
import {
  type ShiftBoardAssignInput,
  ShiftBoardAssignmentType,
  ShiftBoardConflictKind,
  type ShiftBoardData,
  type ShiftBoardDay,
  type ShiftBoardMember,
  type ShiftBoardMoveInput,
  type ShiftBoardRemoveInput,
  ShiftBoardScope,
} from '@resgrid/models';
import { emitRealtimeEvent } from '@resgrid/realtime';
import { FormFactorProvider, useToastStore } from '@resgrid/ui';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React from 'react';
import { Dimensions } from 'react-native';

import responderManifest from '../../../../../apps/omni/variants/responder/variant.json';
import commonEnglish from '../../../../i18n/src/translations/common/en.json';
import { ShiftDayBoardButton } from '../components/shift-day-board-button';
import strings from '../i18n.en.json';
import {
  assignTargets,
  boardDay,
  boardScopes,
  boardShift,
  canChangeDay,
  canChangeGroup,
  memberBadges,
  moveTargets,
  poolCandidates,
  rosterPingMatches,
  SHIFT_BOARD_FAILURE_CODES,
  shiftBoardErrorKey,
  sortedDayGroups,
} from '../lib/board-model';
import { shiftBoardRoutes } from '../routes';
import ShiftDayBoardScreen, { readShiftDayBoardParam } from '../screens/shift-day-board';

const t = (key: string) => key;
const keys = new Set(Object.keys(strings));

const member = (UserId: string, overrides: Partial<ShiftBoardMember> = {}): ShiftBoardMember => ({
  UserId,
  Name: `Member ${UserId}`,
  GroupId: 7,
  Source: 0,
  Pending: false,
  OnLeave: false,
  Hidden: false,
  RoleIds: [],
  Segments: [],
  CertificationWarnings: [],
  Conflicts: [],
  ...overrides,
});

const day = (overrides: Partial<ShiftBoardDay> = {}): ShiftBoardDay => ({
  ShiftDayId: 41,
  ShiftId: 3,
  Date: '2030-12-08',
  StartsOnUtc: '2030-12-08T13:00:00Z',
  EndsOnUtc: '2030-12-09T01:00:00Z',
  IsActive: true,
  IsPast: false,
  LeaveUnavailable: false,
  OpenSlots: 2,
  RequiredShortfall: 1,
  Groups: [
    { GroupId: 7, Needs: [{ RoleId: 5, Needed: 1 }], Members: [member('u1', { RoleIds: [5], Pending: true }), member('u2', { OnLeave: true, TradedFromUserId: 'u9' })] },
    { GroupId: 8, Needs: [], Members: [] },
  ],
  Positions: [],
  ...overrides,
});

const board = (overrides: Partial<ShiftBoardData> = {}, dayOverrides: Partial<ShiftBoardDay> = {}): ShiftBoardData => ({
  Start: '2030-12-08',
  End: '2030-12-08',
  TimeZone: 'UTC',
  CanManage: true,
  StaticCrewsOnDuty: false,
  Shifts: [
    {
      ShiftId: 3,
      Name: 'A Shift',
      StartMinuteOfDay: 780,
      DurationMinutes: 720,
      AssignmentType: 0,
      CanManage: true,
      Groups: [
        { GroupId: 7, Name: 'Station 1', CanManage: true, Roles: [{ RoleId: 5, Required: 2 }] },
        { GroupId: 8, Name: 'Station 2', CanManage: false, Roles: [] },
      ],
    },
  ],
  Roles: [{ RoleId: 5, Name: 'Engineer' }],
  Groups: [
    { GroupId: 7, Name: 'Station 1' },
    { GroupId: 8, Name: 'Station 2' },
  ],
  Members: [
    { UserId: 'u1', Name: 'Member u1', GroupId: 7, RoleIds: [5], Hidden: false },
    { UserId: 'u3', Name: 'Casey Pool', GroupId: 8, RoleIds: [], Hidden: false },
    { UserId: 'u4', Name: 'Alex Pool', GroupId: 7, RoleIds: [], Hidden: false },
    { UserId: 'u5', Name: 'Hidden Pool', GroupId: 7, RoleIds: [], Hidden: true },
  ],
  Days: [day(dayOverrides)],
  ...overrides,
});

const success = (): ShiftBoardOutcome => ({ success: true, error: null, requiresReason: false, laborRuleFindings: [] });

const mockStore = {
  fetchDay: jest.fn(async (_id: string, _options?: { bypassCache?: boolean }): Promise<ShiftBoardData | null> => null),
  assignMember: jest.fn(async (_input: ShiftBoardAssignInput) => success()),
  moveMember: jest.fn(async (_input: ShiftBoardMoveInput) => success()),
  removeMember: jest.fn(async (_input: ShiftBoardRemoveInput) => success()),
};

const setBoard = (value: ShiftBoardData | null, extra: Partial<ReturnType<typeof useShiftBoardStore.getState>> = {}) =>
  useShiftBoardStore.setState({ ...mockStore, daysById: value ? { '41': value } : {}, missingDayIds: {}, busyDayIds: {}, loading: {}, errors: {}, fetchedAt: {}, ...extra });

const toasts = () => useToastStore.getState().toasts.map((toast) => `${toast.type}:${toast.message}`);

/** The shared translations' shape: strings, or sections of them. */
type TranslationSection = { [key: string]: string | TranslationSection };

/** The feature's flat `{prefix}a.b` strings as the shared file nests them (no narrowing: each section is made once and kept by path). */
const nest = (prefix: string, flat: Readonly<Record<string, string>>) => {
  const root: TranslationSection = {};
  const sections = new Map<string, TranslationSection>([['', root]]);

  for (const [key, value] of Object.entries(flat)) {
    const parts = key.slice(prefix.length).split('.');
    const leaf = parts.pop() ?? '';
    let path = '';
    let section = root;

    for (const part of parts) {
      path = `${path}.${part}`;
      const child = sections.get(path) ?? {};

      sections.set(path, child);
      section[part] = child;
      section = child;
    }

    section[leaf] = value;
  }

  return root;
};

const netInfo = (connected: boolean) => {
  const state = { isConnected: connected, isInternetReachable: connected };

  // SAFETY: the board's online check reads only isConnected and isInternetReachable (isNetInfoOnline); the rest of NetInfo's state is unused.
  return state as ReturnType<typeof useNetInfo>;
};

const networkFailure: DataError = { code: 'network', messageKey: 'errors.data.network' };

const initialMetrics = { window: Dimensions.get('window'), screen: Dimensions.get('screen') };
const phone = { width: 390, height: 844, scale: 3, fontScale: 1 };

beforeEach(async () => {
  // A phone unless a test says otherwise: groups only, Add member on each group.
  await act(() => Dimensions.set({ window: phone, screen: phone }));
  resetActiveVariantForTests();
  setActiveVariant(parseVariantManifest(responderManifest));
  Object.values(mockStore).forEach((fn) => fn.mockClear());
  mockStore.assignMember.mockImplementation(async () => success());
  jest.mocked(router.push).mockClear();
  jest.mocked(router.back).mockClear();
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: '41' });
  jest.mocked(useFocusEffect).mockImplementation((effect) => React.useEffect(effect, [effect]));
  jest.mocked(useNetInfo).mockReturnValue(netInfo(true));
  featureFlagsStore.setState({ flags: { 'Shifts.Workspace': { enabled: true } }, isLoaded: true });
  setBoard(board());
});

// Toasts hold a dismiss timer: clear them so no timer outlives the test.
afterEach(async () => {
  useToastStore.getState().clearToasts();
  await act(() => Dimensions.set(initialMetrics));
});

describe('day board lib', () => {
  it('has a message for every failure and every string in the shared English translations', () => {
    for (const code of SHIFT_BOARD_FAILURE_CODES) expect(keys.has(shiftBoardErrorKey(code))).toBe(true);
    expect(shiftBoardErrorKey(null)).toBe('shift_board.error.unknown');
    expect(nest('shift_board.', strings)).toEqual(commonEnglish.shift_board);
  });

  it('reads the asked day only, and who may change it', () => {
    const data = board();
    const current = boardDay(data, '41');

    expect(current?.ShiftDayId).toBe(41);
    expect(boardDay(data, '42')).toBeNull();
    expect(boardDay(null, '41')).toBeNull();
    const shift = current ? boardShift(data, current) : null;

    expect(current && canChangeDay(data, current, shift)).toBe(true);
    expect(canChangeDay(data, day({ IsPast: true }), shift)).toBe(false);
    expect(canChangeDay({ ...data, CanManage: false }, day(), shift)).toBe(false);
    // A group supervisor changes their own group only; group 0 ("no group") is for shift supervisors.
    const groupOnly = { ...data.Shifts[0], CanManage: false };

    expect(canChangeGroup(data, day(), groupOnly, 7)).toBe(true);
    expect(canChangeGroup(data, day(), groupOnly, 8)).toBe(false);
    expect(canChangeGroup(data, day(), groupOnly, null)).toBe(false);
    expect(moveTargets(data, day(), groupOnly, 8)).toEqual([7]);
    // A shift supervisor can add to every group of the day, the member's own group first.
    expect(assignTargets(data, day(), shift, 8)).toEqual([8, 7]);
  });

  it('lists the pool without members already on the day or hidden ones, the group first, by search', () => {
    const data = board();
    const current = day();

    expect(poolCandidates(data, current, '', 8, t).map((entry) => entry.UserId)).toEqual(['u3', 'u4']);
    expect(poolCandidates(data, current, '', 7, t).map((entry) => entry.UserId)).toEqual(['u4', 'u3']);
    expect(poolCandidates(data, current, 'CASEY', null, t).map((entry) => entry.UserId)).toEqual(['u3']);
  });

  it('sorts named groups before "No group", badges Off (never the leave type), pending and trades, and matches pings', () => {
    const data = board({}, { Groups: [{ GroupId: 0, Needs: [], Members: [] }, ...day().Groups] });
    const current = boardDay(data, '41');

    expect(current ? sortedDayGroups(data, current, t).map((group) => group.GroupId) : []).toEqual([7, 8, 0]);
    expect(memberBadges(member('x', { Pending: true, OnLeave: true, TradedFromUserId: 'y' }))).toEqual(['pending', 'off', 'traded']);
    expect(memberBadges(member('x'))).toEqual([]);
    expect(rosterPingMatches('41', '41')).toBe(true);
    expect(rosterPingMatches('', '41')).toBe(true);
    expect(rosterPingMatches(null, '41')).toBe(true);
    expect(rosterPingMatches('42', '41')).toBe(false);
  });

  it('offers "From this day on" only on an assigned shift (a sign-up shift has no standing roster: Core answers not_assigned_shift)', () => {
    const shift = board().Shifts[0];

    expect(boardScopes(shift).map((option) => option.value)).toEqual([ShiftBoardScope.DayOnly, ShiftBoardScope.FromThisDayOn]);
    expect(boardScopes({ ...shift, AssignmentType: ShiftBoardAssignmentType.Signup }).map((option) => option.value)).toEqual([ShiftBoardScope.DayOnly]);
    expect(boardScopes(null).map((option) => option.value)).toEqual([ShiftBoardScope.DayOnly]);
  });

  it('builds the board route only for a safe id and reads only whole-number ids', () => {
    expect(shiftBoardRoutes.day(41)).toBe('/shifts/day/41/board');
    expect(shiftBoardRoutes.day('../41')).toBeNull();
    expect(readShiftDayBoardParam(['41'])).toBe('41');
    expect(readShiftDayBoardParam('0')).toBeNull();
    expect(readShiftDayBoardParam('4a')).toBeNull();
  });
});

describe('day board screen', () => {
  it('sends a link home while Shifts.Workspace is off, without reading anything', async () => {
    featureFlagsStore.setState({ flags: {}, isLoaded: true });
    await render(<ShiftDayBoardScreen />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/home');
    expect(mockStore.fetchDay).not.toHaveBeenCalled();
  });

  it('says so when the route carries no shift day id', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'abc' });
    await render(<ShiftDayBoardScreen />);
    expect(screen.getByTestId('shift-day-board-invalid')).toBeTruthy();
    expect(mockStore.fetchDay).not.toHaveBeenCalled();
  });

  it('loads, then shows not found, or the error with a retry (never an empty board)', async () => {
    setBoard(null, { loading: { day: true } });
    const view = await render(<ShiftDayBoardScreen />);

    expect(screen.getByTestId('shift-day-board-loading')).toBeTruthy();
    expect(mockStore.fetchDay).toHaveBeenCalledWith('41', { bypassCache: true });

    await act(async () => setBoard(null, { missingDayIds: { '41': true } }));
    expect(screen.getByTestId('shift-day-board-missing')).toBeTruthy();

    await act(async () => setBoard(null, { errors: { day: networkFailure } }));
    expect(screen.getByTestId('shift-day-board-failed')).toBeTruthy();
    expect(screen.queryByTestId('shift-day-board-empty')).toBeNull();
    await fireEvent.press(screen.getByTestId('shift-day-board-failed-retry'));
    await waitFor(() => expect(mockStore.fetchDay).toHaveBeenCalledTimes(2));
    view.unmount();
  });

  it('shows the day: window in the department zone, open slots, shortfall, needs, members and their badges', async () => {
    await render(<ShiftDayBoardScreen />);
    expect(screen.getByTestId('shift-day-board-header')).toHaveTextContent(/A Shift/);
    expect(screen.getByTestId('shift-day-board-window')).toHaveTextContent(/shift_roster\.ends_next_day/);
    expect(screen.getByTestId('shift-day-board-open-slots')).toHaveTextContent(/shift_board\.open_slots/);
    expect(screen.getByTestId('shift-day-board-shortfall')).toBeTruthy();
    expect(screen.getByTestId('shift-day-board-group-7-needs')).toHaveTextContent(/shift_board\.need/);
    expect(screen.getByTestId('shift-day-board-member-u1-pending')).toBeTruthy();
    expect(screen.getByTestId('shift-day-board-member-u2-off')).toBeTruthy();
    expect(screen.getByTestId('shift-day-board-member-u2-traded')).toBeTruthy();
    expect(screen.getByTestId('shift-day-board-group-8-empty')).toBeTruthy();
    expect(screen.queryByTestId('shift-day-board-notice')).toBeNull();
    // The shift supervisor may add to every group (group supervisors only to their own).
    expect(screen.getByTestId('shift-day-board-group-7-add')).toBeTruthy();
    expect(screen.getByTestId('shift-day-board-group-8-add')).toBeTruthy();
  });

  it('is read-only for a past day', async () => {
    setBoard(board({}, { IsPast: true }));
    await render(<ShiftDayBoardScreen />);
    expect(screen.getByTestId('shift-day-board-notice')).toHaveTextContent('shift_board.read_only_past');
    expect(screen.queryByTestId('shift-day-board-group-7-add')).toBeNull();
    await fireEvent.press(screen.getByTestId('shift-day-board-member-u1'));
    expect(screen.queryByTestId('shift-day-board-remove')).toBeNull();
  });

  it('is read-only for a member who supervises neither the shift nor a group', async () => {
    setBoard(board({ Shifts: [{ ...board().Shifts[0], CanManage: false, Groups: board().Shifts[0].Groups.map((group) => ({ ...group, CanManage: false })) }] }));
    await render(<ShiftDayBoardScreen />);
    expect(screen.getByTestId('shift-day-board-notice')).toHaveTextContent('shift_board.read_only_not_allowed');
    expect(screen.queryByTestId('shift-day-board-group-7-add')).toBeNull();
  });

  it('turns writes off while offline and says why', async () => {
    jest.mocked(useNetInfo).mockReturnValue(netInfo(false));
    await render(<ShiftDayBoardScreen />);
    expect(screen.getByTestId('shift-day-board-notice')).toHaveTextContent('shift_board.offline');
    expect(screen.queryByTestId('shift-day-board-group-7-add')).toBeNull();
  });

  it('adds a pool member to a group from this day on', async () => {
    await render(<ShiftDayBoardScreen />);
    await fireEvent.press(screen.getByTestId('shift-day-board-group-7-add'));
    expect(screen.getByTestId('shift-day-board-pool-picker')).toBeTruthy();
    // Already on the day (u1) and hidden (u5) members are not offered.
    expect(screen.queryByTestId('shift-day-board-pool-u1')).toBeNull();
    expect(screen.queryByTestId('shift-day-board-pool-u5')).toBeNull();
    await fireEvent.press(screen.getByTestId('shift-day-board-pool-u4'));
    await fireEvent.press(screen.getByTestId(`shift-day-board-scope-${ShiftBoardScope.FromThisDayOn}`));
    await fireEvent.press(screen.getByTestId('shift-day-board-confirm'));
    await waitFor(() => expect(mockStore.assignMember).toHaveBeenCalledWith({ ShiftDayId: 41, UserId: 'u4', GroupId: 7, Scope: ShiftBoardScope.FromThisDayOn, LaborRuleReason: undefined }));
    await waitFor(() => expect(toasts()).toContain('success:shift_board.done.assign:Alex Pool'));
  });

  it('asks for a reason when labor rules want one, then sends again with it', async () => {
    const finding = { LaborRuleSetId: 1, RuleSetVersion: 1, LaborRuleId: 2, Kind: 1, Severity: 1, SeverityName: 'Warning', Measured: 60, Limit: 56, Message: 'Over 56 hours' };

    mockStore.assignMember.mockImplementationOnce(async () => ({ success: false, error: 'requires_reason', requiresReason: true, laborRuleFindings: [finding] }));
    await render(<ShiftDayBoardScreen />);
    await fireEvent.press(screen.getByTestId('shift-day-board-group-7-add'));
    await fireEvent.press(screen.getByTestId('shift-day-board-pool-u4'));
    await fireEvent.press(screen.getByTestId('shift-day-board-confirm'));
    await waitFor(() => expect(screen.getByTestId('shift-day-board-reason')).toBeTruthy());
    expect(screen.getByTestId('shift-day-board-reason-findings')).toHaveTextContent('Warning: Over 56 hours');
    await fireEvent.changeText(screen.getByTestId('shift-day-board-reason-input'), ' Covering a vacancy ');
    await fireEvent.press(screen.getByTestId('shift-day-board-reason-send'));
    await waitFor(() => expect(mockStore.assignMember).toHaveBeenLastCalledWith(expect.objectContaining({ UserId: 'u4', Scope: ShiftBoardScope.DayOnly, LaborRuleReason: 'Covering a vacancy' })));
    await waitFor(() => expect(toasts()).toContain('success:shift_board.done.assign:Alex Pool'));
  });

  it('shows why a blocking labor rule refused the change', async () => {
    const finding = { LaborRuleSetId: 1, RuleSetVersion: 1, LaborRuleId: 2, Kind: 1, Severity: 2, Measured: 30, Limit: 24, Message: 'Over 24 hours in a row' };

    mockStore.assignMember.mockImplementationOnce(async () => ({ success: false, error: 'labor_rule_blocked', requiresReason: false, laborRuleFindings: [finding] }));
    await render(<ShiftDayBoardScreen />);
    await fireEvent.press(screen.getByTestId('shift-day-board-group-7-add'));
    await fireEvent.press(screen.getByTestId('shift-day-board-pool-u3'));
    await fireEvent.press(screen.getByTestId('shift-day-board-confirm'));
    await waitFor(() => expect(screen.getByTestId('shift-day-board-blocked')).toBeTruthy());
    expect(screen.getByTestId('shift-day-board-blocked-findings')).toHaveTextContent('Over 24 hours in a row');
  });

  it('moves and removes a member, and reports a refusal by its code', async () => {
    mockStore.removeMember.mockImplementationOnce(async () => ({ success: false, error: 'day_in_past', requiresReason: false, laborRuleFindings: [] }));
    await render(<ShiftDayBoardScreen />);
    await fireEvent.press(screen.getByTestId('shift-day-board-member-u1'));
    await fireEvent.press(screen.getByTestId('shift-day-board-move'));
    await fireEvent.press(screen.getByTestId('shift-day-board-group-choice-8'));
    await fireEvent.press(screen.getByTestId('shift-day-board-confirm'));
    await waitFor(() => expect(mockStore.moveMember).toHaveBeenCalledWith({ ShiftDayId: 41, UserId: 'u1', FromGroupId: 7, ToGroupId: 8, Scope: ShiftBoardScope.DayOnly, LaborRuleReason: undefined }));

    await fireEvent.press(screen.getByTestId('shift-day-board-member-u2'));
    await fireEvent.press(screen.getByTestId('shift-day-board-remove'));
    await fireEvent.press(screen.getByTestId('shift-day-board-confirm'));
    // Only the member's entry in this group (Core removes every group's entry when GroupId is absent).
    await waitFor(() => expect(mockStore.removeMember).toHaveBeenCalledWith({ ShiftDayId: 41, UserId: 'u2', GroupId: 7, Scope: ShiftBoardScope.DayOnly }));
    await waitFor(() => expect(toasts()).toContain('error:shift_board.error.day_in_past'));
  });

  it('offers only "This day only" on a sign-up shift', async () => {
    setBoard(board({ Shifts: [{ ...board().Shifts[0], AssignmentType: ShiftBoardAssignmentType.Signup }] }));
    await render(<ShiftDayBoardScreen />);
    await fireEvent.press(screen.getByTestId('shift-day-board-group-7-add'));
    await fireEvent.press(screen.getByTestId('shift-day-board-pool-u4'));
    expect(screen.getByTestId(`shift-day-board-scope-${ShiftBoardScope.DayOnly}`)).toBeTruthy();
    expect(screen.queryByTestId(`shift-day-board-scope-${ShiftBoardScope.FromThisDayOn}`)).toBeNull();
  });

  it('names a conflict by its label, and an unnamed one (Core sends Kind as a number) as another assignment', async () => {
    const conflicts = [
      { Kind: ShiftBoardConflictKind.Segment, Label: 'B Shift', StartsOnUtc: '2030-12-08T13:00:00Z', EndsOnUtc: '2030-12-08T20:00:00Z' },
      { Kind: ShiftBoardConflictKind.Deployment, Label: '', StartsOnUtc: '2030-12-08T13:00:00Z', EndsOnUtc: '2030-12-08T20:00:00Z' },
    ];

    setBoard(board({}, { Groups: [{ GroupId: 7, Needs: [], Members: [member('u1', { Conflicts: conflicts })] }] }));
    await render(<ShiftDayBoardScreen />);
    expect(screen.getByTestId('shift-day-board-member-u1')).toHaveTextContent(/shift_board\.conflict/);
  });

  it('reads the day again for its own roster pings and shift-wide ones, not for other days', async () => {
    await render(<ShiftDayBoardScreen />);
    await waitFor(() => expect(mockStore.fetchDay).toHaveBeenCalledTimes(1));
    await act(async () => emitRealtimeEvent('shiftRosterUpdated', '42', '{}'));
    expect(mockStore.fetchDay).toHaveBeenCalledTimes(1);
    await act(async () => emitRealtimeEvent('shiftRosterUpdated', '41', '{}'));
    await waitFor(() => expect(mockStore.fetchDay).toHaveBeenCalledTimes(2));
    await act(async () => emitRealtimeEvent('shiftRosterUpdated', null, '{}'));
    await waitFor(() => expect(mockStore.fetchDay).toHaveBeenCalledTimes(3));
  });

  it('shows the pool beside the groups on a large screen', async () => {
    await render(
      <FormFactorProvider kiosk>
        <ShiftDayBoardScreen />
      </FormFactorProvider>
    );
    expect(screen.getByTestId('shift-day-board-pool')).toBeTruthy();
    expect(screen.queryByTestId('shift-day-board-group-7-add')).toBeNull();
    await fireEvent.press(screen.getByTestId('shift-day-board-pool-panel-u3'));
    // The shift supervisor can add to either group (and "no group"): the group is asked first.
    await fireEvent.press(screen.getByTestId('shift-day-board-group-choice-8'));
    await fireEvent.press(screen.getByTestId('shift-day-board-confirm'));
    await waitFor(() => expect(mockStore.assignMember).toHaveBeenCalledWith(expect.objectContaining({ UserId: 'u3', GroupId: 8 })));
  });
});

describe('day board button', () => {
  it('opens the board for a supervisor while Shifts.Workspace is on, and is absent otherwise', async () => {
    const view = await render(<ShiftDayBoardButton shiftDayId="41" canManage />);

    await fireEvent.press(screen.getByTestId('shift-day-board-open'));
    expect(router.push).toHaveBeenCalledWith('/shifts/day/41/board');
    view.unmount();

    await render(<ShiftDayBoardButton shiftDayId="41" canManage={false} />);
    expect(screen.queryByTestId('shift-day-board-open')).toBeNull();

    featureFlagsStore.setState({ flags: {}, isLoaded: true });
    await render(<ShiftDayBoardButton shiftDayId={41} canManage />);
    expect(screen.queryByTestId('shift-day-board-open')).toBeNull();
  });
});
