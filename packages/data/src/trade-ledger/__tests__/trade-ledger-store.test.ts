import * as api from '@resgrid/api';
import { type DepartmentTradeLedger, type MemberTradeLedger, TradeDebtState, type TradeLedgerAccess, type TradeLedgerDebt, TradeLedgerEntryKind } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, httpError, networkError, ok } from '../../__tests__/helpers';
import { tradeLedgerFailure, useTradeLedgerStore } from '../trade-ledger-store';

jest.mock('@resgrid/api', () => {
  const actual = jest.requireActual('@resgrid/api');

  return {
    ...actual,
    getTradeLedgerAccess: jest.fn(),
    getMyTradeLedger: jest.fn(),
    getMemberTradeLedger: jest.fn(),
    getDepartmentTradeLedger: jest.fn(),
    getTradeRules: jest.fn(),
    forgiveTradeHours: jest.fn(),
  };
});

const access = (overrides: Partial<TradeLedgerAccess> = {}): TradeLedgerAccess => ({ Enabled: true, CanManage: false, LockedToGroup: false, CanEditRules: false, ...overrides });

const debt = (overrides: Partial<TradeLedgerDebt> = {}): TradeLedgerDebt => ({
  Entry: {
    EntryId: 41,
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
  Rules: { ApprovalMode: 0, RepaymentDays: 90, NotifyOverdue: true },
  Balances: [{ OtherUserId: 'user-b', OtherName: 'Sam Lead', Owes: 0, IsOwed: 24, Net: 24, OverdueHours: 0, TradedHours: 24 }],
  Debts: [debt()],
  History: [debt().Entry],
  ...overrides,
});

const department = (): DepartmentTradeLedger => ({ Members: [{ UserId: 'user-b', Name: 'Sam Lead', Owes: 24, IsOwed: 0, OverdueHours: 0, OpenDebts: 1 }], OpenDebts: [debt()] });

const reset = async () => defaultResetRegistry.getStoreResets().get('data.trade-ledger')?.('logout');

beforeEach(async () => {
  jest.clearAllMocks();
  await createDataTestRuntime({ variant: 'responder' });
  await reset();
});

describe('trade ledger store: reads', () => {
  it('is available once the access answers, and unavailable when the flag is off (404)', async () => {
    jest.mocked(api.getTradeLedgerAccess).mockResolvedValueOnce(ok(access({ CanManage: true })));
    await useTradeLedgerStore.getState().fetchAccess();
    expect(useTradeLedgerStore.getState()).toMatchObject({ availability: 'available', access: { CanManage: true } });

    jest.mocked(api.getTradeLedgerAccess).mockRejectedValueOnce(httpError(404));
    await useTradeLedgerStore.getState().fetchAccess({ bypassCache: true });
    expect(useTradeLedgerStore.getState()).toMatchObject({ availability: 'unavailable', access: null });
  });

  it('keeps my ledger, and a failed read offline does not hide the ledger', async () => {
    jest.mocked(api.getMyTradeLedger).mockResolvedValueOnce(ok(ledger()));
    await useTradeLedgerStore.getState().fetchMine();
    expect(useTradeLedgerStore.getState().mine?.HoursOwedToMember).toBe(24);

    jest.mocked(api.getMyTradeLedger).mockRejectedValueOnce(networkError());
    await useTradeLedgerStore.getState().fetchMine({ bypassCache: true });
    expect(useTradeLedgerStore.getState().mine?.HoursOwedToMember).toBe(24);
    expect(useTradeLedgerStore.getState().errors.mine?.code).toBe('network');
    expect(useTradeLedgerStore.getState().availability).not.toBe('unavailable');
  });

  it('keeps the trade rules when a later read fails offline, and drops them when the flag is off (404)', async () => {
    jest.mocked(api.getTradeRules).mockResolvedValueOnce(ok({ ApprovalMode: 0, LeadTimeHours: 12, NotifyOverdue: true }));
    await useTradeLedgerStore.getState().fetchRules();
    await useTradeLedgerStore.getState().fetchRules();
    expect(api.getTradeRules).toHaveBeenCalledTimes(1);
    expect(useTradeLedgerStore.getState().rules?.LeadTimeHours).toBe(12);

    jest.mocked(api.getTradeRules).mockRejectedValueOnce(networkError());
    await useTradeLedgerStore.getState().fetchRules({ bypassCache: true });
    expect(useTradeLedgerStore.getState().rules?.LeadTimeHours).toBe(12);

    jest.mocked(api.getTradeRules).mockRejectedValueOnce(httpError(404));
    await useTradeLedgerStore.getState().fetchRules({ bypassCache: true });
    expect(useTradeLedgerStore.getState()).toMatchObject({ rules: null, availability: 'unavailable' });
  });

  it('marks a member outside the manager’s scope as missing and reads the access again', async () => {
    jest.mocked(api.getMemberTradeLedger).mockRejectedValueOnce(httpError(404));
    jest.mocked(api.getTradeLedgerAccess).mockResolvedValueOnce(ok(access({ CanManage: true })));
    expect(await useTradeLedgerStore.getState().fetchMember('user-z')).toBeNull();
    expect(api.getMemberTradeLedger).toHaveBeenCalledWith(expect.anything(), { userId: 'user-z' });
    expect(useTradeLedgerStore.getState().missingMemberIds).toEqual({ 'user-z': true });
    expect(api.getTradeLedgerAccess).toHaveBeenCalled();

    jest.mocked(api.getMemberTradeLedger).mockResolvedValueOnce(ok(ledger({ UserId: 'user-b' })));
    await useTradeLedgerStore.getState().fetchMember('user-z', { bypassCache: true });
    expect(useTradeLedgerStore.getState().missingMemberIds).toEqual({});
    expect(useTradeLedgerStore.getState().membersById['user-z']?.UserId).toBe('user-b');
  });

  it('drops the department ledger when it answers 404 (no longer a manager) without hiding the member’s own', async () => {
    jest.mocked(api.getDepartmentTradeLedger).mockResolvedValueOnce(ok(department()));
    await useTradeLedgerStore.getState().fetchDepartment();
    expect(useTradeLedgerStore.getState().department?.Members).toHaveLength(1);

    jest.mocked(api.getDepartmentTradeLedger).mockRejectedValueOnce(httpError(404));
    jest.mocked(api.getTradeLedgerAccess).mockResolvedValueOnce(ok(access()));
    await useTradeLedgerStore.getState().fetchDepartment({ bypassCache: true });
    expect(useTradeLedgerStore.getState().department).toBeNull();
    expect(api.getTradeLedgerAccess).toHaveBeenCalled();
    expect(useTradeLedgerStore.getState().availability).not.toBe('unavailable');
  });
});

describe('trade ledger store: forgive', () => {
  it('forgives part or all of a debt and reads every ledger on screen again', async () => {
    jest.mocked(api.getMyTradeLedger).mockResolvedValue(ok(ledger()));
    jest.mocked(api.getDepartmentTradeLedger).mockResolvedValue(ok(department()));
    await useTradeLedgerStore.getState().fetchMine();
    await useTradeLedgerStore.getState().fetchDepartment();
    jest.clearAllMocks();
    jest.mocked(api.getMyTradeLedger).mockResolvedValue(ok(ledger({ HoursOwedToMember: 12 })));
    jest.mocked(api.getDepartmentTradeLedger).mockResolvedValue(ok(department()));
    jest.mocked(api.forgiveTradeHours).mockResolvedValueOnce(ok({ Success: true, Errors: [] }));

    expect(await useTradeLedgerStore.getState().forgive(41, 12)).toBe(true);
    expect(api.forgiveTradeHours).toHaveBeenCalledWith(expect.anything(), { EntryId: 41, Hours: 12 });
    expect(api.getMyTradeLedger).toHaveBeenCalled();
    expect(api.getDepartmentTradeLedger).toHaveBeenCalled();
    expect(useTradeLedgerStore.getState()).toMatchObject({ actionError: null, mine: { HoursOwedToMember: 12 } });
  });

  it('says why a forgive was refused (answered 200 with Success false) and still reads the ledger again', async () => {
    jest.mocked(api.getMyTradeLedger).mockResolvedValue(ok(ledger()));
    await useTradeLedgerStore.getState().fetchMine();
    jest.mocked(api.forgiveTradeHours).mockResolvedValueOnce(ok({ Success: false, Error: 'nothing_owed', Errors: ['nothing_owed'] }, 'Failure'));

    expect(await useTradeLedgerStore.getState().forgive(41, null)).toBe(false);
    expect(api.forgiveTradeHours).toHaveBeenCalledWith(expect.anything(), { EntryId: 41, Hours: null });
    expect(useTradeLedgerStore.getState().actionError).toBe('nothing_owed');
    expect(api.getMyTradeLedger).toHaveBeenCalledTimes(2);
  });

  it('says offline when no answer came, and hides the ledger when the flag was turned off', async () => {
    jest.mocked(api.forgiveTradeHours).mockRejectedValueOnce(networkError());
    expect(await useTradeLedgerStore.getState().forgive(41, null)).toBe(false);
    expect(useTradeLedgerStore.getState().actionError).toBe('network');

    jest.mocked(api.forgiveTradeHours).mockRejectedValueOnce(httpError(404));
    expect(await useTradeLedgerStore.getState().forgive(41, null)).toBe(false);
    expect(useTradeLedgerStore.getState()).toMatchObject({ availability: 'unavailable', actionError: 'trade_ledger_disabled' });
  });

  it('reads only Core’s codes as known refusals', () => {
    expect(tradeLedgerFailure('not_allowed')).toBe('not_allowed');
    expect(tradeLedgerFailure('brand_new')).toBe('unknown');
    expect(tradeLedgerFailure(null)).toBe('unknown');
  });

  it('forgets everything on sign-out', async () => {
    jest.mocked(api.getMyTradeLedger).mockResolvedValueOnce(ok(ledger()));
    await useTradeLedgerStore.getState().fetchMine();
    await reset();
    expect(useTradeLedgerStore.getState()).toMatchObject({ availability: 'unknown', mine: null, department: null, membersById: {} });
  });
});
