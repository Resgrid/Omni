// The Jest setup must load before @resgrid/ui (gluestack, NativeWind): keep this side-effect import first.
import '../../status/__tests__/test-setup';

import { featureFlagsStore } from '@resgrid/auth';
import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant } from '@resgrid/config';
import { type DataLocationFix, type PunchCorrection, type PunchRange, useTimecardsStore } from '@resgrid/data';
import {
  PayCodeCategory,
  PayLineKind,
  PayRuleKind,
  TimecardState,
  TimeEntrySource,
  TimePunchKind,
  type WorkforcePayModuleAccess,
  type WorkforcePunchStatus,
  type WorkforceTimecardBoardRow,
  type WorkforceTimecardBoardView,
  type WorkforceTimecardDetailView,
  type WorkforceTimePunch,
} from '@resgrid/models';
import { useToastStore } from '@resgrid/ui';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React from 'react';

import responderManifest from '../../../../../apps/omni/variants/responder/variant.json';
import commonEnglish from '../../../../i18n/src/translations/common/en.json';
import { timecardsVisibility } from '../hooks/use-timecards-visibility';
import strings from '../i18n.en.json';
import {
  adjacentPeriodDates,
  approveBlockedKey,
  builtEntryHintKey,
  effectivePunches,
  findingTitle,
  lineWindow,
  parseHoursText,
  punchGeofenceMode,
  timecardErrorKey,
  timecardTabs,
  timeEntrySourceKey,
} from '../lib/timecard-format';
import { readTimecardParam, timecardRoutes } from '../routes';
import TimecardDetailScreen from '../screens/timecard-detail';
import TimecardsScreen from '../screens/timecards';

const mockReveal = jest.fn(async () => undefined);

jest.mock('@resgrid/features/data-protection', () => ({
  ...jest.requireActual('@resgrid/features/data-protection'),
  useProtectedReveal: () => ({ isRevealed: false, isRequesting: false, reveal: () => mockReveal(), conceal: jest.fn() }),
}));

/** The punch's fresh fix (a checked clock asks for one); each test sets what the device answers. */
const mockAcquireLocationFix = jest.fn();

jest.mock('@resgrid/location', () => ({
  ...jest.requireActual('@resgrid/location'),
  acquireLocationFix: () => mockAcquireLocationFix(),
  getLocationFixErrorMessage: (outcome: string) => `location.${outcome}`,
}));

const FLAGS = { 'Workforce.Pro': { enabled: true }, 'Workforce.Timecards': { enabled: true } };

const access = (overrides: Partial<WorkforcePayModuleAccess> = {}): WorkforcePayModuleAccess => ({
  Offered: true,
  Writable: true,
  ReadOnly: false,
  InDunningGrace: false,
  HoldsSeat: true,
  IsDepartmentAdmin: false,
  CanManagePay: false,
  CanApproveTimecards: false,
  CanExportPayroll: false,
  TimecardsEnabled: true,
  TimeClockEnabled: true,
  AccrualsEnabled: true,
  PayrollExportEnabled: false,
  ...overrides,
});

const detail = (overrides: Partial<WorkforceTimecardDetailView> = {}, state: number = TimecardState.Open, id = 'card-1'): WorkforceTimecardDetailView => ({
  Timecard: {
    Id: id,
    UserId: 'user-a',
    PeriodStart: '2026-12-01T00:00:00',
    PeriodEnd: '2026-12-14T00:00:00',
    State: state,
    TotalHours: 96,
    RegularHours: 80,
    OvertimeHours: 16,
    DoubleTimeHours: 0,
    LeaveHours: 0,
    OtherHours: 0,
    CompEarnedHours: 0,
    FindingCount: 0,
    BlockingCount: 0,
    CompElectionHours: 0,
    Revision: 3,
  },
  Entries: [
    { Entry: { Id: 'e1', TimecardId: id, UserId: 'user-a', WorkDate: '2026-12-02T00:00:00', Hours: 24, Source: 0, IsSystem: true, IsExcluded: false, SleepInterrupted: false, Revision: 1 }, Note: 'Covered Engine 2' },
  ],
  Lines: [],
  Findings: [],
  Events: [],
  PayCodes: [],
  Balances: [],
  Money: { Currency: 'USD', EstimatedLaborCost: 2400, NeedsReview: false },
  IsOwn: true,
  CanEdit: true,
  CanSubmit: true,
  CanApprove: false,
  CanReturn: false,
  CanLock: false,
  CanReopen: false,
  Withheld: false,
  ...overrides,
});

const punchRow = (id: string, kind: number, punchedOn: string, overrides: Partial<WorkforceTimePunch> = {}): WorkforceTimePunch => ({
  Id: id,
  UserId: 'user-a',
  Kind: kind,
  PunchedOn: punchedOn,
  Source: 1,
  IsVoid: false,
  ...overrides,
});

const boardRow = (overrides: Partial<WorkforceTimecardBoardRow> = {}): WorkforceTimecardBoardRow => ({
  UserId: 'user-a',
  Name: 'Alex Crew',
  TimecardId: 'card-2',
  State: TimecardState.Submitted,
  TotalHours: 96,
  RegularHours: 80,
  OvertimeHours: 16,
  DoubleTimeHours: 0,
  LeaveHours: 0,
  OtherHours: 0,
  FindingCount: 0,
  BlockingCount: 0,
  Revision: 2,
  ...overrides,
});

const board = (rows: WorkforceTimecardBoardRow[]): WorkforceTimecardBoardView => ({
  Calendars: [],
  PeriodStart: '2026-12-01T00:00:00',
  PeriodEnd: '2026-12-14T00:00:00',
  PreviousPeriodStart: '2026-11-17T00:00:00',
  NextPeriodStart: '2026-12-15T00:00:00',
  Rows: rows,
  MoneyVisible: false,
  IsConfigured: true,
});

const store = {
  fetchAccess: jest.fn(async () => null),
  fetchMyTimecard: jest.fn(async (_date?: string | null) => null),
  fetchTimecard: jest.fn(async (_id: string) => null),
  fetchBoard: jest.fn(async () => undefined),
  fetchClock: jest.fn(async () => undefined),
  fetchBalances: jest.fn(async () => undefined),
  fetchLedger: jest.fn(async (_bankId: string) => null),
  fetchPunches: jest.fn(async (_range: PunchRange) => null),
  saveEntry: jest.fn(async () => true),
  excludeEntry: jest.fn(async () => true),
  setCompElection: jest.fn(async () => true),
  overrideFinding: jest.fn(async () => true),
  submit: jest.fn(async (_cardId: string) => true),
  approve: jest.fn(async (_cardId: string) => true),
  returnCard: jest.fn(async (_cardId: string, _reason: string) => true),
  refresh: jest.fn(async () => true),
  punch: jest.fn(async (_kind: number, _location?: DataLocationFix | null) => true),
  correctPunch: jest.fn(async (_correction: PunchCorrection, _cardId?: string | null) => true),
  generateBoard: jest.fn(async () => true),
};

const clock = (overrides: Partial<WorkforcePunchStatus> = {}): WorkforcePunchStatus => ({ Enabled: true, ClockedIn: false, Today: [], ...overrides });

const toasts = () => useToastStore.getState().toasts.map((toast) => toast.message);

const toastsOf = (type: string) =>
  useToastStore
    .getState()
    .toasts.filter((toast) => toast.type === type)
    .map((toast) => toast.message);

/** The shared translations' shape: strings, or sections of them. */
type TranslationSection = { [key: string]: string | TranslationSection };

/** The feature's flat `{prefix}a.b` strings as the shared file nests them (each section made once and kept by path). */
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

beforeEach(() => {
  resetActiveVariantForTests();
  setActiveVariant(parseVariantManifest(responderManifest));
  Object.values(store).forEach((fn) => fn.mockClear());
  mockReveal.mockClear();
  mockAcquireLocationFix.mockReset();
  mockAcquireLocationFix.mockResolvedValue({ outcome: 'acquired', location: { coords: { latitude: 39.5, longitude: -119.8, accuracy: 12 }, timestamp: 0 } });
  jest.mocked(router.push).mockClear();
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  jest.mocked(useFocusEffect).mockImplementation((effect) => React.useEffect(effect, [effect]));
  featureFlagsStore.setState({ flags: FLAGS, isLoaded: true });
  useTimecardsStore.setState({
    ...store,
    availability: 'available',
    access: access(),
    myDate: null,
    myCardId: 'card-1',
    cardsById: { 'card-1': detail() },
    missingCardIds: {},
    board: null,
    clock: null,
    balances: null,
    ledgersByBank: {},
    punchesByRange: {},
    actionError: null,
    loading: {},
    errors: {},
  });
});

afterEach(() => useToastStore.getState().clearToasts());

describe('timecards lib', () => {
  it('offers each tab only to the members who use it', () => {
    expect(timecardTabs(access())).toEqual(['mine', 'clock', 'balances']);
    expect(timecardTabs(access({ TimeClockEnabled: false, AccrualsEnabled: false }))).toEqual(['mine']);
    expect(timecardTabs(access({ CanApproveTimecards: true }))).toEqual(['mine', 'clock', 'balances', 'approvals']);
    // A supervisor without a seat only approves; a member without a seat still opens My timecard (it says why there is no card).
    expect(timecardTabs(access({ CanApproveTimecards: true, HoldsSeat: false }))).toEqual(['approvals']);
    expect(timecardTabs(access({ HoldsSeat: false }))).toEqual(['mine']);
    expect(timecardTabs(null)).toEqual(['mine']);
  });

  it('builds a line’s window from its times, past midnight included', () => {
    expect(lineWindow('2026-12-02', '08:00', '12:30')).toEqual({ startsOnLocal: '2026-12-02T08:00:00', endsOnLocal: '2026-12-02T12:30:00', hours: 4.5 });
    expect(lineWindow('2026-12-31', '22:00', '06:00')).toEqual({ startsOnLocal: '2026-12-31T22:00:00', endsOnLocal: '2027-01-01T06:00:00', hours: 8 });
    expect(lineWindow('2026-12-02', '', '06:00')).toBeNull();
  });

  it('counts only punches not voided or replaced by a correction, oldest first', () => {
    const punches = [
      punchRow('p2', TimePunchKind.Out, '2026-12-02T12:00:00'),
      punchRow('p1', TimePunchKind.In, '2026-12-02T08:00:00'),
      punchRow('p3', TimePunchKind.Out, '2026-12-02T12:30:00', { ReplacesPunchId: 'P2' }),
      punchRow('p4', TimePunchKind.In, '2026-12-02T13:00:00'),
      punchRow('p5', TimePunchKind.In, '2026-12-02T08:00:00', { IsVoid: true, ReplacesPunchId: 'p4' }),
    ];

    expect(effectivePunches(punches).map((punch) => punch.Id)).toEqual(['p1', 'p3']);
  });

  it('reads periods, hours and refusals', () => {
    expect(adjacentPeriodDates({ PeriodStart: '2026-12-01T00:00:00', PeriodEnd: '2026-12-14T00:00:00' })).toEqual({ previous: '2026-11-30', next: '2026-12-15' });
    expect(parseHoursText('7,5')).toBe(7.5);
    expect(parseHoursText('12')).toBe(12);
    expect(parseHoursText('1000')).toBeNull();
    expect(parseHoursText('two')).toBeNull();
    expect(timecardErrorKey('FindingsBlockApproval')).toBe('timecards.errors.FindingsBlockApproval');
    expect(timecardErrorKey('SomethingNew')).toBe('timecards.errors.unknown');
    expect(timecardErrorKey(null)).toBe('timecards.errors.unknown');
  });

  it('names traded shifts: the credit, the shift worked for another member and the trade_excluded note', () => {
    const t = (key: string) => key;

    expect(timeEntrySourceKey(TimeEntrySource.TradeCredit)).toBe('timecards.source.trade_credit');
    expect(timeEntrySourceKey(TimeEntrySource.TradeWorked)).toBe('timecards.source.trade_worked');
    expect(findingTitle(t, { Label: null, RuleKind: 0, Code: 'trade_excluded' })).toBe('timecards.note.trade_excluded');
    expect(findingTitle(t, { Label: null, RuleKind: PayRuleKind.TradedTime, Code: null })).toBe('timecards.rule.traded_time');
    expect(findingTitle(t, { Label: 'Kelly day trade', RuleKind: PayRuleKind.TradedTime, Code: null })).toBe('Kelly day trade');
  });

  it('names the new findings by the server’s label first, else by code, and an unknown code generically', () => {
    const t = (key: string) => key;

    expect(findingTitle(t, { Label: null, RuleKind: 0, Code: 'outside_geofence' })).toBe('timecards.note.outside_geofence');
    expect(findingTitle(t, { Label: null, RuleKind: 0, Code: 'nominal_fee_ceiling' })).toBe('timecards.note.nominal_fee_ceiling');
    expect(findingTitle(t, { Label: '  ', RuleKind: 0, Code: 'status_guard' })).toBe('timecards.note.status_guard');
    expect(findingTitle(t, { Label: null, RuleKind: 0, Code: 'balance_short' })).toBe('timecards.note.balance_short');
    expect(findingTitle(t, { Label: 'Volunteer stipend cap', RuleKind: 0, Code: 'nominal_fee_ceiling' })).toBe('Volunteer stipend cap');
    // A rule this app does not know yet reads by its code, and a code it does not know as a general note.
    expect(findingTitle(t, { Label: null, RuleKind: 199, Code: 'status_guard' })).toBe('timecards.note.status_guard');
    expect(findingTitle(t, { Label: null, RuleKind: 0, Code: 'something_new' })).toBe('timecards.note.other');
  });

  it('labels server-built lines by source, an unknown source generically, and says which built-line hint applies', () => {
    expect(timeEntrySourceKey(TimeEntrySource.Callback)).toBe('timecards.source.callback');
    expect(timeEntrySourceKey(TimeEntrySource.Holdover)).toBe('timecards.source.holdover');
    expect(timeEntrySourceKey(TimeEntrySource.Training)).toBe('timecards.source.training');
    expect(timeEntrySourceKey(TimeEntrySource.CallResponse)).toBe('timecards.source.call_response');
    expect(timeEntrySourceKey(99)).toBe('timecards.source.other');
    expect(builtEntryHintKey(TimeEntrySource.Roster)).toBe('timecards.entry.system_hint');
    expect(builtEntryHintKey(TimeEntrySource.TimeOff)).toBe('timecards.entry.system_hint');
    expect(builtEntryHintKey(TimeEntrySource.Callback)).toBe('timecards.entry.built_hint');
    expect(builtEntryHintKey(99)).toBe('timecards.entry.built_hint');
  });

  it('reads the approve block reason, the punch-location mode and the new refusals', () => {
    expect(approveBlockedKey('approver_has_lines')).toBe('timecards.errors.ApproverHasLines');
    expect(approveBlockedKey('something_new')).toBe('timecards.approve_blocked_other');
    expect(approveBlockedKey(null)).toBeNull();
    expect(approveBlockedKey(' ')).toBeNull();
    expect(punchGeofenceMode(null)).toBe(0);
    expect(punchGeofenceMode({})).toBe(0);
    expect(punchGeofenceMode({ GeofenceMode: 1 })).toBe(1);
    expect(punchGeofenceMode({ GeofenceMode: 2 })).toBe(2);
    expect(punchGeofenceMode({ GeofenceMode: 7 })).toBe(1);
    expect(punchGeofenceMode({ GeofenceMode: -1 })).toBe(0);

    for (const code of ['ApproverHasLines', 'StepUpRequired', 'LocationRequired', 'OutsideGeofence']) expect(timecardErrorKey(code)).toBe(`timecards.errors.${code}`);
  });

  it('has every string it names, in the shared English translations too', () => {
    expect(nest('timecards.', strings)).toEqual(commonEnglish.timecards);
  });

  it('builds safe routes and reads route ids', () => {
    expect(timecardRoutes.list()).toBe('/timecards');
    expect(timecardRoutes.list('mine')).toBe('/timecards');
    expect(timecardRoutes.list('clock')).toBe('/timecards?tab=clock');
    expect(timecardRoutes.detail('card-2')).toBe('/timecards/card-2');
    expect(timecardRoutes.detail('../x')).toBeNull();
    expect(timecardRoutes.bank('bank-1')).toBe('/timecards/bank/bank-1');
    expect(readTimecardParam(['card-2', 'x'])).toBe('card-2');
    expect(readTimecardParam('undefined')).toBeNull();
    expect(readTimecardParam('../x')).toBeNull();
  });
});

describe('timecards gating', () => {
  it('decides visibility from the module, both flags and the access answer', () => {
    const base = { hasModule: true, flags: 'enabled' as const, availability: 'available' as const };
    expect(timecardsVisibility(base)).toBe('visible');
    expect(timecardsVisibility({ ...base, hasModule: false })).toBe('hidden');
    expect(timecardsVisibility({ ...base, flags: 'disabled' })).toBe('hidden');
    expect(timecardsVisibility({ ...base, availability: 'unknown' })).toBe('loading');
    expect(timecardsVisibility({ ...base, availability: 'unavailable' })).toBe('hidden');
    expect(timecardsVisibility({ ...base, availability: 'unavailable', rechecking: true })).toBe('loading');
    expect(timecardsVisibility({ ...base, flags: 'unknown', availability: 'unavailable' })).toBe('loading');
  });

  it('sends time and pay home without Workforce.Timecards, reading no card', async () => {
    featureFlagsStore.setState({ flags: { 'Workforce.Pro': { enabled: true }, 'Workforce.Timecards': { enabled: false } }, isLoaded: true });
    await render(<TimecardsScreen />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/home');
    expect(store.fetchMyTimecard).not.toHaveBeenCalled();
  });

  it('waits for the first access answer', async () => {
    useTimecardsStore.setState({ availability: 'unknown' });
    await render(<TimecardsScreen />);
    expect(screen.getByTestId('timecards-gate-loading')).toBeTruthy();
    expect(store.fetchMyTimecard).not.toHaveBeenCalled();
  });

  it('shows the read-only banner after a lapse and offers no changes', async () => {
    useTimecardsStore.setState({ access: access({ Writable: false, ReadOnly: true, TimeClockEnabled: false, AccrualsEnabled: false }) });
    await render(<TimecardsScreen />);
    expect(screen.getByTestId('timecards-read-only')).toBeTruthy();
    expect(screen.queryByTestId('timecard-submit')).toBeNull();
    expect(screen.queryByTestId('timecard-entry-add')).toBeNull();
  });
});

describe('My timecard', () => {
  beforeEach(() => {
    useTimecardsStore.setState({ access: access({ TimeClockEnabled: false, AccrualsEnabled: false }) });
  });

  it('reads the current period and shows its lines, with the calculated-by-Resgrid note', async () => {
    await render(<TimecardsScreen />);
    expect(store.fetchMyTimecard).toHaveBeenCalledWith(null, { bypassCache: true });
    expect(screen.getByTestId('timecard-view')).toBeTruthy();
    expect(screen.getByTestId('timecard-day-2026-12-02')).toHaveTextContent(/Covered Engine 2/);
    expect(screen.getByTestId('timecard-calculated-note')).toHaveTextContent('timecards.calculated_note');
    expect(screen.queryByTestId('timecard-protected')).toBeNull();
  });

  it('moves to the previous period by a date inside it', async () => {
    await render(<TimecardsScreen />);
    await fireEvent.press(screen.getByTestId('timecard-previous'));
    expect(store.fetchMyTimecard).toHaveBeenLastCalledWith('2026-11-30', { bypassCache: true });
  });

  it('signs and submits the card only after the confirm step', async () => {
    await render(<TimecardsScreen />);
    await fireEvent.press(screen.getByTestId('timecard-submit'));
    expect(store.submit).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('timecard-reason-confirm'));
    expect(store.submit).toHaveBeenCalledWith('card-1');
    await waitFor(() => expect(toasts()).toEqual(['timecards.done.submitted']));
  });

  it('says in the sheet why a submit was refused', async () => {
    store.submit.mockImplementationOnce(async () => {
      useTimecardsStore.setState({ actionError: { code: 'conflict', status: 409, problemType: 'time_pay_TimecardNotOpen', messageKey: '' } });

      return false;
    });
    await render(<TimecardsScreen />);
    await fireEvent.press(screen.getByTestId('timecard-submit'));
    await fireEvent.press(screen.getByTestId('timecard-reason-confirm'));
    await waitFor(() => expect(screen.getByTestId('timecard-reason-error')).toHaveTextContent('timecards.errors.TimecardNotOpen'));
  });

  it('closes the sign sheet and asks for a review when the card was rebuilt since it was read', async () => {
    store.submit.mockImplementationOnce(async () => {
      useTimecardsStore.setState({ actionError: { code: 'conflict', status: 409, problemType: 'time_pay_TimecardChanged', messageKey: '' } });

      return false;
    });
    await render(<TimecardsScreen />);
    await fireEvent.press(screen.getByTestId('timecard-submit'));
    await fireEvent.press(screen.getByTestId('timecard-reason-confirm'));
    await waitFor(() => expect(screen.getByTestId('timecard-changed')).toHaveTextContent('timecards.errors.TimecardChanged'));
    expect(screen.queryByTestId('timecard-reason-confirm')).toBeNull();
    expect(toastsOf('warning')).toEqual(['timecards.errors.TimecardChanged']);

    // Signing again starts from the sign step: the member confirms on the card they now see.
    await fireEvent.press(screen.getByTestId('timecard-submit'));
    await fireEvent.press(screen.getByTestId('timecard-reason-confirm'));
    expect(store.submit).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.queryByTestId('timecard-changed')).toBeNull());
  });

  it('shows lines Resgrid built from callbacks, holdovers, training and call responses read only with their source, and an unknown source generically', async () => {
    const built = (id: string, source: number) => ({
      Entry: { Id: id, TimecardId: 'card-1', UserId: 'user-a', WorkDate: '2026-12-03T00:00:00', Hours: 2, Source: source, IsSystem: true, IsExcluded: false, SleepInterrupted: false, Revision: 1 },
    });

    useTimecardsStore.setState({
      cardsById: {
        'card-1': detail({
          Entries: [
            built('b-callback', TimeEntrySource.Callback),
            built('b-holdover', TimeEntrySource.Holdover),
            built('b-training', TimeEntrySource.Training),
            built('b-call', TimeEntrySource.CallResponse),
            built('b-new', 99),
          ],
        }),
      },
    });
    await render(<TimecardsScreen />);
    expect(screen.getByTestId('timecard-entry-b-callback')).toHaveTextContent(/timecards.source.callback/);
    expect(screen.getByTestId('timecard-entry-b-holdover')).toHaveTextContent(/timecards.source.holdover/);
    expect(screen.getByTestId('timecard-entry-b-training')).toHaveTextContent(/timecards.source.training/);
    expect(screen.getByTestId('timecard-entry-b-call')).toHaveTextContent(/timecards.source.call_response/);
    expect(screen.getByTestId('timecard-entry-b-new')).toHaveTextContent(/timecards.source.other/);
    // Built lines change only their sleep mark and note.
    expect(screen.getByTestId('timecard-entry-edit-b-callback')).toHaveTextContent('timecards.entry.mark');
    await fireEvent.press(screen.getByTestId('timecard-entry-edit-b-callback'));
    expect(screen.getByTestId('timecard-entry-system-hint')).toHaveTextContent('timecards.entry.built_hint');
    expect(screen.queryByTestId('timecard-entry-kind')).toBeNull();
    await fireEvent.press(screen.getByTestId('timecard-entry-save'));
    expect(store.saveEntry).toHaveBeenCalledWith('card-1', expect.objectContaining({ Id: 'b-callback', Source: TimeEntrySource.Callback, Hours: 2, Revision: 1 }));
  });

  it('shows the new findings by the label the server sends, else by code', async () => {
    useTimecardsStore.setState({
      cardsById: {
        'card-1': detail({
          Findings: [
            { Key: '0:outside', RuleKind: 0, Code: 'outside_geofence', Severity: 1, Date: '2026-12-02T00:00:00', Value: 0, Limit: 0, Overridden: false },
            { Key: '0:fee', RuleKind: 0, Code: 'nominal_fee_ceiling', Severity: 1, Date: '2026-12-02T00:00:00', Value: 0, Limit: 0, Label: 'Stipend over the cap', Overridden: false },
          ],
        }),
      },
    });
    await render(<TimecardsScreen />);
    expect(screen.getByTestId('timecard-finding-0:outside')).toHaveTextContent(/timecards.note.outside_geofence/);
    expect(screen.getByTestId('timecard-finding-0:fee')).toHaveTextContent(/Stipend over the cap/);
    // A member's own card offers no override (the server sends no CanOverride).
    expect(screen.queryByTestId('timecard-finding-override-0:outside')).toBeNull();
  });

  it('keeps withheld pay and notes behind the protected-data unlock', async () => {
    useTimecardsStore.setState({ cardsById: { 'card-1': detail({ Withheld: true, Money: null, Entries: [{ ...detail().Entries[0], Note: null }] }) } });
    await render(<TimecardsScreen />);
    expect(screen.getByTestId('timecard-protected')).toBeTruthy();
    expect(screen.queryByText(/Covered Engine 2/)).toBeNull();
    expect(screen.queryByTestId('timecard-money')).toBeNull();
    await fireEvent.press(screen.getByTestId('timecard-unlock'));
    expect(mockReveal).toHaveBeenCalled();
  });

  it('shows hours × rate only as an estimated labor cost, never pay components or employer cost, even to a pay setup manager', async () => {
    useTimecardsStore.setState({
      access: access({ CanManagePay: true, TimeClockEnabled: false, AccrualsEnabled: false }),
      cardsById: {
        'card-1': detail({
          Money: { Currency: 'USD', BaseRate: 25, EstimatedLaborCost: 2400, NeedsReview: false },
          Lines: [{ Date: '2026-12-02T00:00:00', PayCodeName: 'Regular', Category: PayCodeCategory.Regular, Kind: PayLineKind.Worked, Hours: 24, Rate: 25, EstimatedCost: 600 }],
        }),
      },
    });
    await render(<TimecardsScreen />);
    expect(screen.getByTestId('timecard-money')).toHaveTextContent(/timecards.cost_estimate/);
    expect(screen.getByTestId('timecard-estimated-labor-cost')).toHaveTextContent(/timecards.estimated_labor_cost.*\$2,400\.00/);
    expect(screen.getByTestId('timecard-estimate-note')).toHaveTextContent('timecards.estimate_note');
    expect(screen.getByTestId('timecard-pay-lines-cost-heading')).toHaveTextContent('timecards.estimated_cost_short');
    expect(screen.getByTestId('timecard-pay-day-2026-12-02')).toHaveTextContent(/\$600\.00/);
    expect(screen.queryByTestId('timecard-employer-cost')).toBeNull();
    expect(screen.queryByTestId('timecard-loaded-cost')).toBeNull();
  });

  it('says why there is no card when the member holds no seat', async () => {
    useTimecardsStore.setState({ myCardId: null, cardsById: {}, errors: { mine: { code: 'forbidden', status: 403, problemType: 'time_pay_SeatRequired', messageKey: '' } } });
    await render(<TimecardsScreen />);
    expect(screen.getByTestId('timecard-mine-missing')).toHaveTextContent(/timecards.no_seat/);
  });
});

describe('Time clock', () => {
  beforeEach(() => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ tab: 'clock' });
  });

  it('clocks in without the device location unless the member turns it on', async () => {
    useTimecardsStore.setState({ clock: clock() });
    await render(<TimecardsScreen />);
    expect(store.fetchClock).toHaveBeenCalledWith({ bypassCache: true });
    expect(store.fetchMyTimecard).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('timecard-clock-punch'));
    expect(store.punch).toHaveBeenCalledWith(TimePunchKind.In, null);
    await waitFor(() => expect(toasts()).toEqual(['timecards.clock.clocked_in_done']));
    expect(mockAcquireLocationFix).not.toHaveBeenCalled();
    expect(screen.queryByTestId('timecard-clock-geofence')).toBeNull();
  });

  it('takes a fresh position with each punch while the department checks punch locations, and says when one was away from the sites', async () => {
    useTimecardsStore.setState({ clock: clock({ GeofenceMode: 1 }) });
    store.punch.mockImplementationOnce(async () => {
      useTimecardsStore.setState({ clock: clock({ GeofenceMode: 1, ClockedIn: true, LastPunchOutsideGeofence: true }) });

      return true;
    });
    await render(<TimecardsScreen />);
    // The opt-in switch gives way to the department's hint.
    expect(screen.queryByTestId('timecard-clock-location')).toBeNull();
    expect(screen.getByTestId('timecard-clock-geofence')).toHaveTextContent('timecards.clock.geofence_warn');

    await fireEvent.press(screen.getByTestId('timecard-clock-punch'));
    expect(mockAcquireLocationFix).toHaveBeenCalledTimes(1);
    expect(store.punch).toHaveBeenCalledWith(TimePunchKind.In, { latitude: 39.5, longitude: -119.8, accuracy: 12 });
    await waitFor(() => expect(toastsOf('warning')).toEqual(['timecards.clock.last_outside']));
    expect(screen.getByTestId('timecard-clock-last-outside')).toHaveTextContent('timecards.clock.last_outside');
  });

  it('names the location obstacle and the department’s refusal when a required position cannot be had', async () => {
    useTimecardsStore.setState({ clock: clock({ GeofenceMode: 2 }) });
    mockAcquireLocationFix.mockResolvedValueOnce({ outcome: 'permission-denied', location: null });
    store.punch.mockImplementationOnce(async () => {
      useTimecardsStore.setState({ actionError: { code: 'rejected', status: 400, problemType: 'time_pay_LocationRequired', messageKey: '' } });

      return false;
    });
    await render(<TimecardsScreen />);
    expect(screen.getByTestId('timecard-clock-geofence')).toHaveTextContent('timecards.clock.geofence_require');

    await fireEvent.press(screen.getByTestId('timecard-clock-punch'));
    // Sent anyway: the server decides, and says why it refused.
    expect(store.punch).toHaveBeenCalledWith(TimePunchKind.In, null);
    await waitFor(() => expect(toastsOf('error')).toEqual(['timecards.errors.LocationRequired']));
    expect(screen.getByTestId('timecard-clock-location-problem')).toHaveTextContent('location.permission-denied');
  });

  it('says the member is away from every punch site when the department refuses the punch', async () => {
    useTimecardsStore.setState({ clock: clock({ GeofenceMode: 2 }) });
    store.punch.mockImplementationOnce(async () => {
      useTimecardsStore.setState({ actionError: { code: 'forbidden', status: 403, problemType: 'time_pay_OutsideGeofence', messageKey: '' } });

      return false;
    });
    await render(<TimecardsScreen />);
    await fireEvent.press(screen.getByTestId('timecard-clock-punch'));
    await waitFor(() => expect(toastsOf('error')).toEqual(['timecards.errors.OutsideGeofence']));
    expect(screen.queryByTestId('timecard-clock-location-problem')).toBeNull();
  });

  it('clocks out a member who is clocked in and lists today’s punches', async () => {
    useTimecardsStore.setState({ clock: clock({ ClockedIn: true, Today: [punchRow('p1', TimePunchKind.In, '2026-12-02T08:00:00')] }) });
    await render(<TimecardsScreen />);
    expect(screen.getByTestId('timecard-clock-punch-p1')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('timecard-clock-punch'));
    expect(store.punch).toHaveBeenCalledWith(TimePunchKind.Out, null);
  });

  it('says the clock is off instead of offering a punch', async () => {
    useTimecardsStore.setState({ clock: clock({ Enabled: false }) });
    await render(<TimecardsScreen />);
    expect(screen.getByTestId('timecard-clock-off')).toBeTruthy();
    expect(screen.queryByTestId('timecard-clock-punch')).toBeNull();
  });
});

describe('Approvals', () => {
  beforeEach(() => {
    useTimecardsStore.setState({ access: access({ HoldsSeat: false, CanApproveTimecards: true }) });
  });

  it('shows the board for supervisors only, waiting cards first, and opens a member’s card', async () => {
    useTimecardsStore.setState({ board: board([boardRow({ UserId: 'user-b', Name: 'Sam Lead', TimecardId: null, State: null }), boardRow()]) });
    await render(<TimecardsScreen />);
    expect(store.fetchBoard).toHaveBeenCalledWith(undefined, { bypassCache: true });
    expect(screen.getByTestId('timecard-board-waiting')).toBeTruthy();
    // Building cards takes a seat: an approver without one sees the board only.
    expect(screen.queryByTestId('timecard-board-build')).toBeNull();
    await fireEvent.press(screen.getByTestId('timecard-board-row-user-a'));
    expect(router.push).toHaveBeenCalledWith('/timecards/card-2');
  });

  it('offers a seated approver to build the cards a period is missing', async () => {
    useTimecardsStore.setState({ access: access({ CanApproveTimecards: true }), board: board([boardRow({ UserId: 'user-b', Name: 'Sam Lead', TimecardId: null, State: null })]) });
    jest.mocked(useLocalSearchParams).mockReturnValue({ tab: 'approvals' });
    await render(<TimecardsScreen />);
    await fireEvent.press(screen.getByTestId('timecard-board-build'));
    expect(store.generateBoard).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(toasts()).toEqual(['timecards.done.built']));
  });

  it('is not offered to a member who does not approve timecards', async () => {
    useTimecardsStore.setState({ access: access({ TimeClockEnabled: false, AccrualsEnabled: false }) });
    jest.mocked(useLocalSearchParams).mockReturnValue({ tab: 'approvals' });
    await render(<TimecardsScreen />);
    expect(screen.queryByTestId('timecard-board')).toBeNull();
    expect(store.fetchBoard).not.toHaveBeenCalled();
  });
});

describe('TimecardDetailScreen (supervisor)', () => {
  const memberCard = (overrides: Partial<WorkforceTimecardDetailView> = {}) =>
    detail({ IsOwn: false, MemberName: 'Alex Crew', CanEdit: false, CanSubmit: false, CanApprove: true, CanReturn: true, CanOverride: true, ...overrides }, TimecardState.Submitted, 'card-2');

  beforeEach(() => {
    useTimecardsStore.setState({ access: access({ CanApproveTimecards: true }), cardsById: { 'card-2': memberCard() } });
  });

  it('approves a member’s card after the confirm step and shows their punches for corrections', async () => {
    await render(<TimecardDetailScreen timecardId="card-2" />);
    expect(store.fetchTimecard).toHaveBeenCalledWith('card-2', { bypassCache: true });
    expect(store.fetchPunches).toHaveBeenCalledWith({ userId: 'user-a', from: '2026-12-01', to: '2026-12-14' }, { bypassCache: true });
    expect(screen.getByTestId('timecard-punches')).toBeTruthy();
    expect(screen.queryByTestId('timecard-submit')).toBeNull();
    await fireEvent.press(screen.getByTestId('timecard-approve'));
    await fireEvent.press(screen.getByTestId('timecard-reason-confirm'));
    expect(store.approve).toHaveBeenCalledWith('card-2');
  });

  it('voids a member’s punch only with a reason, keeping the original as the one replaced', async () => {
    useTimecardsStore.setState({
      punchesByRange: { 'user-a|2026-12-01|2026-12-14': [punchRow('p1', TimePunchKind.In, '2026-12-02T08:00:00'), punchRow('p2', TimePunchKind.Out, '2026-12-02T12:00:00', { IsVoid: true, ReplacesPunchId: 'p0' })] },
    });
    await render(<TimecardDetailScreen timecardId="card-2" />);
    // A void row never shows as a punch of its own.
    expect(screen.getByTestId('timecard-punch-p1')).toBeTruthy();
    expect(screen.queryByTestId('timecard-punch-p2')).toBeNull();

    await fireEvent.press(screen.getByTestId('timecard-punch-void-p1'));
    await fireEvent.press(screen.getByTestId('timecard-punch-confirm'));
    expect(store.correctPunch).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('timecard-punch-reason'), 'Clocked in twice');
    await fireEvent.press(screen.getByTestId('timecard-punch-confirm'));
    expect(store.correctPunch).toHaveBeenCalledWith({ userId: 'user-a', kind: TimePunchKind.In, void: true, replacesPunchId: 'p1', reason: 'Clocked in twice' }, 'card-2');
    await waitFor(() => expect(toasts()).toEqual(['timecards.done.punch_corrected']));
  });

  it('shows a member’s punches without corrections when the server does not let the supervisor act on the card', async () => {
    useTimecardsStore.setState({
      cardsById: { 'card-2': memberCard({ CanOverride: false }) },
      punchesByRange: { 'user-a|2026-12-01|2026-12-14': [punchRow('p1', TimePunchKind.In, '2026-12-02T08:00:00')] },
    });
    await render(<TimecardDetailScreen timecardId="card-2" />);
    expect(screen.getByTestId('timecard-punch-p1')).toBeTruthy();
    expect(screen.queryByTestId('timecard-punch-void-p1')).toBeNull();
  });

  it('says another approver must approve when the supervisor added lines to the card, instead of offering Approve', async () => {
    useTimecardsStore.setState({ cardsById: { 'card-2': memberCard({ CanApprove: false, ApproveBlockedReason: 'approver_has_lines' }) } });
    await render(<TimecardDetailScreen timecardId="card-2" />);
    expect(screen.queryByTestId('timecard-approve')).toBeNull();
    expect(screen.getByTestId('timecard-approve-blocked')).toHaveTextContent('timecards.errors.ApproverHasLines');
    // Return stays with its own flag.
    expect(screen.getByTestId('timecard-return')).toBeTruthy();
  });

  it('says the approval needs the identity check when the supervisor leaves it unfinished', async () => {
    store.approve.mockImplementationOnce(async () => {
      useTimecardsStore.setState({ actionError: { code: 'forbidden', status: 403, problemType: 'step_up_required', messageKey: '' } });

      return false;
    });
    await render(<TimecardDetailScreen timecardId="card-2" />);
    await fireEvent.press(screen.getByTestId('timecard-approve'));
    await fireEvent.press(screen.getByTestId('timecard-reason-confirm'));
    await waitFor(() => expect(screen.getByTestId('timecard-reason-error')).toHaveTextContent('timecards.errors.StepUpRequired'));
  });

  it('returns a card only with a reason', async () => {
    await render(<TimecardDetailScreen timecardId="card-2" />);
    await fireEvent.press(screen.getByTestId('timecard-return'));
    await fireEvent.press(screen.getByTestId('timecard-reason-confirm'));
    expect(store.returnCard).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('timecard-reason-input'), 'Callback on 12/3 missing');
    await fireEvent.press(screen.getByTestId('timecard-reason-confirm'));
    expect(store.returnCard).toHaveBeenCalledWith('card-2', 'Callback on 12/3 missing');
  });

  it('tells a card that could not be read from one the caller may not see, and refuses a bad id', async () => {
    useTimecardsStore.setState({ cardsById: {}, errors: { card: { code: 'network', messageKey: 'errors.data.network' } } });
    const { unmount } = await render(<TimecardDetailScreen timecardId="card-9" />);
    expect(screen.getByTestId('timecard-detail-failed')).toBeTruthy();
    await unmount();

    useTimecardsStore.setState({ missingCardIds: { 'card-9': true } });
    const second = await render(<TimecardDetailScreen timecardId="card-9" />);
    expect(screen.getByTestId('timecard-detail-missing')).toBeTruthy();
    await second.unmount();

    jest.mocked(useLocalSearchParams).mockReturnValue({ id: '../x' });
    await render(<TimecardDetailScreen />);
    expect(screen.getByTestId('timecard-invalid')).toBeTruthy();
  });
});
