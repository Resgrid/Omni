// The Jest setup must load before @resgrid/ui (gluestack, NativeWind): keep this side-effect import first.
import '../../status/__tests__/test-setup';

import { featureFlagsStore } from '@resgrid/auth';
import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant } from '@resgrid/config';
import { useTradeLedgerStore } from '@resgrid/data';
import { type DepartmentTradeLedger, type MemberTradeLedger, TradeAdjustmentReason, TradeApprovalMode, TradeDebtState, type TradeLedgerAccess, type TradeLedgerDebt, TradeLedgerEntryKind } from '@resgrid/models';
import { useToastStore } from '@resgrid/ui';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';

import responderManifest from '../../../../../apps/omni/variants/responder/variant.json';
import { tradeLedgerVisibility } from '../hooks/use-trade-ledger-visibility';
import { adjustmentReasonKey, debtStateKey, entryKindKey, formatLedgerDate, orderDebts, parseLedgerHours, tradeLedgerErrorKey, tradeLedgerTabs, tradeRuleLines } from '../lib/trade-ledger-format';
import { readTradeLedgerParam, tradeLedgerRoutes } from '../routes';
import TradeLedgerScreen from '../screens/trade-ledger';
import TradeLedgerMemberScreen from '../screens/trade-ledger-member';

const FLAGS = { 'Shifts.TradeLedger': { enabled: true } };

const access = (overrides: Partial<TradeLedgerAccess> = {}): TradeLedgerAccess => ({ Enabled: true, CanManage: false, LockedToGroup: false, CanEditRules: false, ...overrides });

const debt = (entryId: number, overrides: Partial<TradeLedgerDebt> = {}): TradeLedgerDebt => ({
  Entry: {
    EntryId: entryId,
    Kind: TradeLedgerEntryKind.Worked,
    Leg: 1,
    OwedByUserId: 'user-b',
    OwedByName: 'Sam Lead',
    OwedToUserId: 'user-a',
    OwedToName: 'Alex Crew',
    WorkDate: '2026-11-20',
    Hours: 24,
    DueOn: '2027-02-18',
    OccurredOnUtc: '2026-11-21T08:00:00',
  },
  RepaidHours: 0,
  ForgivenHours: 0,
  RemainingHours: 24,
  State: TradeDebtState.Owed,
  DaysOverdue: 0,
  CanForgive: true,
  ...overrides,
});

const ledger = (overrides: Partial<MemberTradeLedger> = {}): MemberTradeLedger => ({
  UserId: 'user-a',
  Name: 'Alex Crew',
  HoursOwed: 0,
  HoursOwedToMember: 24,
  OverdueHours: 0,
  Rules: { ApprovalMode: TradeApprovalMode.ShiftSetting, MaxOpenRequests: 3, MaxHoursOwed: null, RepaymentDays: 90, NotifyOverdue: true },
  Balances: [{ OtherUserId: 'user-b', OtherName: 'Sam Lead', Owes: 0, IsOwed: 24, Net: 24, OverdueHours: 0, TradedHours: 24 }],
  Debts: [debt(41)],
  History: [debt(41).Entry],
  ...overrides,
});

const department = (overrides: Partial<DepartmentTradeLedger> = {}): DepartmentTradeLedger => ({
  Members: [{ UserId: 'user-b', Name: 'Sam Lead', Owes: 24, IsOwed: 0, OverdueHours: 0, OpenDebts: 1 }],
  OpenDebts: [debt(41)],
  ...overrides,
});

const store = {
  fetchAccess: jest.fn(async () => null),
  fetchMine: jest.fn(async () => null),
  fetchMember: jest.fn(async (_userId: string) => null),
  fetchDepartment: jest.fn(async () => null),
  forgive: jest.fn(async (_entryId: number, _hours: number | null) => true),
  clearActionError: jest.fn(),
};

const toasts = () => useToastStore.getState().toasts.map((toast) => toast.message);

beforeEach(() => {
  resetActiveVariantForTests();
  setActiveVariant(parseVariantManifest(responderManifest));
  Object.values(store).forEach((fn) => fn.mockClear());
  store.forgive.mockImplementation(async () => true);
  jest.mocked(router.push).mockClear();
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  featureFlagsStore.setState({ flags: FLAGS, isLoaded: true });
  useTradeLedgerStore.setState({
    ...store,
    availability: 'available',
    access: access(),
    mine: ledger(),
    membersById: {},
    missingMemberIds: {},
    department: null,
    actionError: null,
    loading: {},
    errors: {},
  });
});

afterEach(() => useToastStore.getState().clearToasts());

describe('trade ledger lib', () => {
  it('offers the department tab only to ledger managers', () => {
    expect(tradeLedgerTabs(access())).toEqual(['mine']);
    expect(tradeLedgerTabs(access({ CanManage: true }))).toEqual(['mine', 'department']);
    expect(tradeLedgerTabs(null)).toEqual(['mine']);
  });

  it('names states, rows, reasons and refusals, unknown values included', () => {
    expect(debtStateKey(TradeDebtState.PartlyRepaid)).toBe('trade_ledger.state.partly_repaid');
    expect(debtStateKey(99)).toBe('trade_ledger.state.owed');
    expect(entryKindKey(TradeLedgerEntryKind.OverdueNotified)).toBe('trade_ledger.kind.overdue_notified');
    expect(entryKindKey(99)).toBe('trade_ledger.kind.adjusted');
    expect(adjustmentReasonKey(TradeAdjustmentReason.PaidOut)).toBe('trade_ledger.reason.paid_out');
    expect(adjustmentReasonKey(null)).toBeNull();
    expect(tradeLedgerErrorKey('nothing_owed')).toBe('trade_ledger.errors.nothing_owed');
    expect(tradeLedgerErrorKey('policy_required')).toBe('trade_ledger.errors.unknown');
    expect(tradeLedgerErrorKey(null)).toBe('trade_ledger.errors.unknown');
  });

  it('reads typed hours and department-local dates', () => {
    expect(parseLedgerHours('4,5')).toBe(4.5);
    expect(parseLedgerHours(' 12 ')).toBe(12);
    expect(parseLedgerHours('0')).toBeNull();
    expect(parseLedgerHours('1000')).toBeNull();
    expect(parseLedgerHours('two')).toBeNull();
    expect(formatLedgerDate('2026-11-20', 'en-US')).toBe('Nov 20, 2026');
    expect(formatLedgerDate('soon', 'en-US')).toBe('');
  });

  it('lists overdue debts first, then the oldest due, then the settled ones', () => {
    const settled = debt(1, { RemainingHours: 0, State: TradeDebtState.Repaid });
    const later = debt(2, { Entry: { ...debt(2).Entry, DueOn: '2027-03-01' } });
    const sooner = debt(3, { Entry: { ...debt(3).Entry, DueOn: '2027-01-01' } });
    const overdue = debt(4, { State: TradeDebtState.Overdue, DaysOverdue: 3, Entry: { ...debt(4).Entry, DueOn: '2027-05-01' } });

    expect(orderDebts([settled, later, sooner, overdue]).map((row) => row.Entry.EntryId)).toEqual([4, 3, 2, 1]);
  });

  it('lists the rules read only, a missing limit as no limit', () => {
    const t = (key: string, options?: Record<string, string | number>) => (options ? `${key}:${Object.values(options).join(',')}` : key);
    const lines = tradeRuleLines(t, ledger().Rules, 'en-US');

    expect(lines.map((line) => [line.key, line.value])).toEqual([
      ['approval', 'trade_ledger.rules.approval_shift'],
      ['approval-above', 'trade_ledger.rules.no_limit'],
      ['max-open', '3'],
      ['max-hours', 'trade_ledger.rules.no_limit'],
      ['lead-time', 'trade_ledger.rules.no_limit'],
      ['repayment', '90'],
      ['notify', 'trade_ledger.rules.on'],
    ]);
    expect(tradeRuleLines(t, null)).toEqual([]);
  });

  it('builds safe routes and reads route ids', () => {
    expect(tradeLedgerRoutes.list()).toBe('/shifts/trade-ledger');
    expect(tradeLedgerRoutes.list('department')).toBe('/shifts/trade-ledger?tab=department');
    expect(tradeLedgerRoutes.member('user-b')).toBe('/shifts/trade-ledger/member/user-b');
    expect(tradeLedgerRoutes.member('../x')).toBeNull();
    expect(readTradeLedgerParam(['user-b', 'x'])).toBe('user-b');
    expect(readTradeLedgerParam('undefined')).toBeNull();
  });
});

describe('trade ledger gating', () => {
  it('decides visibility from the Shifts module, the flag and the access answer', () => {
    const base = { hasModule: true, flags: 'enabled' as const, availability: 'available' as const };
    expect(tradeLedgerVisibility(base)).toBe('visible');
    expect(tradeLedgerVisibility({ ...base, hasModule: false })).toBe('hidden');
    expect(tradeLedgerVisibility({ ...base, flags: 'disabled' })).toBe('hidden');
    expect(tradeLedgerVisibility({ ...base, flags: 'unknown' })).toBe('loading');
    expect(tradeLedgerVisibility({ ...base, availability: 'unknown' })).toBe('loading');
    expect(tradeLedgerVisibility({ ...base, availability: 'unavailable' })).toBe('hidden');
    expect(tradeLedgerVisibility({ ...base, availability: 'unavailable', rechecking: true })).toBe('loading');
  });

  it('sends the member home without Shifts.TradeLedger, reading no ledger', async () => {
    featureFlagsStore.setState({ flags: { 'Shifts.TradeLedger': { enabled: false } }, isLoaded: true });
    await render(<TradeLedgerScreen />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/home');
    expect(store.fetchMine).not.toHaveBeenCalled();
  });

  it('waits for the first access answer, and offers another try when it fails', async () => {
    useTradeLedgerStore.setState({ availability: 'unknown', access: null });
    await render(<TradeLedgerScreen />);
    expect(screen.getByTestId('trade-ledger-gate-loading')).toBeTruthy();
    expect(store.fetchAccess).toHaveBeenCalled();

    await act(async () => useTradeLedgerStore.setState({ errors: { access: { code: 'network', messageKey: 'errors.data.network' } } }));
    await waitFor(() => expect(screen.getByTestId('trade-ledger-gate-failed')).toBeTruthy());
  });
});

describe('my trade ledger', () => {
  it('shows my totals, the hours owed, balances, history and the rules, with no department tab', async () => {
    await render(<TradeLedgerScreen />);

    expect(store.fetchMine).toHaveBeenCalledWith({ bypassCache: true });
    expect(screen.queryByTestId('shared-tabs')).toBeNull();
    expect(screen.getByTestId('trade-ledger-total-owed')).toHaveTextContent(/trade_ledger.totals.owed_to_you/);
    expect(screen.getByTestId('trade-ledger-total-owed')).toHaveTextContent(/trade_ledger.hours_value:24/);
    expect(screen.getByTestId('trade-ledger-informational')).toBeTruthy();
    expect(screen.getByTestId('trade-ledger-debt-41')).toHaveTextContent(/trade_ledger.debt.owes_you:Sam Lead/);
    expect(screen.getByTestId('trade-ledger-debt-41')).toHaveTextContent(/trade_ledger.debt.due:Feb 18, 2027/);
    expect(screen.getByTestId('trade-ledger-debt-state-41')).toHaveTextContent('trade_ledger.state.owed');
    expect(screen.getByTestId('trade-ledger-balance-user-b')).toHaveTextContent(/trade_ledger.totals.owed_to_you trade_ledger.hours_value:24/);
    expect(screen.getByTestId('trade-ledger-history-41')).toHaveTextContent(/trade_ledger.kind.worked/);
    expect(screen.getByTestId('trade-ledger-rule-repayment')).toHaveTextContent(/90/);
  });

  it('offers Forgive only where the server allows it', async () => {
    useTradeLedgerStore.setState({
      mine: ledger({ HoursOwed: 8, Debts: [debt(41), debt(42, { CanForgive: false, Entry: { ...debt(42).Entry, OwedByUserId: 'user-a', OwedToUserId: 'user-b', OwedToName: 'Sam Lead' } })] }),
    });
    await render(<TradeLedgerScreen />);

    expect(screen.getByTestId('trade-ledger-forgive-41')).toBeTruthy();
    expect(screen.queryByTestId('trade-ledger-forgive-42')).toBeNull();
    expect(screen.getByTestId('trade-ledger-debt-42')).toHaveTextContent(/trade_ledger.debt.you_owe:Sam Lead/);
  });

  it('forgives every hour still owed, then says so', async () => {
    await render(<TradeLedgerScreen />);
    await fireEvent.press(screen.getByTestId('trade-ledger-forgive-41'));

    expect(screen.getByTestId('trade-ledger-forgive-subject')).toHaveTextContent(/trade_ledger.debt.owes_you:Sam Lead/);
    await fireEvent.press(screen.getByTestId('trade-ledger-forgive-confirm'));

    await waitFor(() => expect(store.forgive).toHaveBeenCalledWith(41, null));
    await waitFor(() => expect(toasts()).toContain('trade_ledger.forgiven_done'));
    expect(screen.queryByTestId('trade-ledger-forgive-subject')).toBeNull();
  });

  it('forgives part of the hours, refusing more than are still owed', async () => {
    await render(<TradeLedgerScreen />);
    await fireEvent.press(screen.getByTestId('trade-ledger-forgive-41'));
    await fireEvent(screen.getByTestId('trade-ledger-forgive-all'), 'valueChange', false);

    await fireEvent.changeText(screen.getByTestId('trade-ledger-forgive-hours'), '30');
    expect(screen.getByTestId('trade-ledger-forgive-hours-invalid')).toHaveTextContent('trade_ledger.forgive_hours_invalid:24');
    await fireEvent.press(screen.getByTestId('trade-ledger-forgive-confirm'));
    expect(store.forgive).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId('trade-ledger-forgive-hours'), '12,5');
    expect(screen.queryByTestId('trade-ledger-forgive-hours-invalid')).toBeNull();
    await fireEvent.press(screen.getByTestId('trade-ledger-forgive-confirm'));
    await waitFor(() => expect(store.forgive).toHaveBeenCalledWith(41, 12.5));
  });

  it('says why a forgive was refused and keeps the sheet open', async () => {
    store.forgive.mockImplementationOnce(async () => {
      useTradeLedgerStore.setState({ actionError: 'nothing_owed' });

      return false;
    });
    await render(<TradeLedgerScreen />);
    await fireEvent.press(screen.getByTestId('trade-ledger-forgive-41'));
    await fireEvent.press(screen.getByTestId('trade-ledger-forgive-confirm'));

    await waitFor(() => expect(screen.getByTestId('trade-ledger-forgive-error')).toHaveTextContent('trade_ledger.errors.nothing_owed'));
    expect(screen.getByTestId('trade-ledger-forgive-subject')).toBeTruthy();
    expect(toasts()).not.toContain('trade_ledger.forgiven_done');
  });

  it('offers another try when my ledger could not be read', async () => {
    useTradeLedgerStore.setState({ mine: null, errors: { mine: { code: 'network', messageKey: 'errors.data.network' } } });
    await render(<TradeLedgerScreen />);
    await waitFor(() => expect(screen.getByTestId('trade-ledger-mine-failed')).toBeTruthy());
  });
});

describe('department trade ledger', () => {
  it('lists member totals and the hours still owed for ledger managers, and opens a member', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ tab: 'department' });
    useTradeLedgerStore.setState({ access: access({ CanManage: true }), department: department() });
    await render(<TradeLedgerScreen />);

    expect(screen.getByTestId('shared-tab-department')).toBeTruthy();
    expect(store.fetchDepartment).toHaveBeenCalledWith({ bypassCache: true });
    expect(screen.getByTestId('trade-ledger-member-user-b')).toHaveTextContent(/trade_ledger.department.open_count:1/);
    expect(screen.getByTestId('trade-ledger-debt-41')).toHaveTextContent(/trade_ledger.debt.owes:Sam Lead,Alex Crew/);
    expect(screen.getByTestId('trade-ledger-forgive-41')).toBeTruthy();
    expect(screen.getByTestId('trade-ledger-department-web')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('trade-ledger-member-user-b'));
    expect(router.push).toHaveBeenCalledWith('/shifts/trade-ledger/member/user-b');
  });
});

describe('a member’s trade ledger', () => {
  it('shows the member’s ledger from the manager’s side', async () => {
    useTradeLedgerStore.setState({ access: access({ CanManage: true }), membersById: { 'user-b': ledger({ UserId: 'user-b', Name: 'Sam Lead', HoursOwed: 24, HoursOwedToMember: 0 }) } });
    await render(<TradeLedgerMemberScreen userId="user-b" />);

    expect(store.fetchMember).toHaveBeenCalledWith('user-b', { bypassCache: true });
    expect(screen.getByTestId('trade-ledger-member-screen')).toBeTruthy();
    expect(screen.getByTestId('trade-ledger-total-owes')).toHaveTextContent(/trade_ledger.totals.owes/);
    expect(screen.getByTestId('trade-ledger-debt-41')).toHaveTextContent(/trade_ledger.debt.owes:Sam Lead,Alex Crew/);
    expect(screen.getByTestId('trade-ledger-history-41')).toHaveTextContent(/trade_ledger.debt.owes:Sam Lead,Alex Crew/);
  });

  it('says when the member is not the manager’s to see, and when the route has no member', async () => {
    useTradeLedgerStore.setState({ missingMemberIds: { 'user-z': true } });
    await render(<TradeLedgerMemberScreen userId="user-z" />);
    expect(screen.getByTestId('trade-ledger-member-missing')).toHaveTextContent(/trade_ledger.member_missing/);

    jest.mocked(useLocalSearchParams).mockReturnValue({ id: '../x' });
    await screen.rerender(<TradeLedgerMemberScreen />);
    expect(screen.getByTestId('trade-ledger-member-invalid')).toBeTruthy();
  });
});
