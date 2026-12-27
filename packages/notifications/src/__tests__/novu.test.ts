// Novu inbox configuration per variant: subscriber id + HMAC hash (Responder/BigBoard user, Dispatch its own Dispatch
// user subscriber with the user one as fallback, Unit unit, IC IC user), placeholder credentials until everything
// arrives, the web enablement flag, the always-mounted provider and inbox item → target (Unit's inbox-reference tests,
// generalized).
import { ApiError, DISPATCH_PUSH_SOURCE } from '@resgrid/api';
import type { VariantId } from '@resgrid/config';
import { createElement, type ReactNode, useEffect } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { getPushSource, getPushSubjectKind, type NotificationsSession } from '../configure';
import { buildNovuSubscriberId, inboxItemTarget, isNovuInboxEnabled, NOVU_PLACEHOLDER_CONFIG, type NovuInboxConfig, resolveNovuInboxConfig, resolveNovuSubscriberKind, selectNovuSubscriberHash } from '../novu';
import { NotificationsInboxProvider, openInboxItem, SUBSCRIBER_HASH_ATTEMPTS_BEFORE_SETTLING, useInboxUnreadCount, useNovuInboxConfig, type UseNovuInboxConfigInput, useUnitSubscriberHash } from '../novu-provider';
import { configureForTest, defaultSession, flushAll, selectVariant, type TestContext } from './helpers';

const mockProviderProps: Record<string, unknown>[] = [];
const mockUseCounts = jest.fn();

jest.mock('@novu/react-native', () => ({
  NovuProvider: (props: Record<string, unknown> & { children?: ReactNode }) => {
    const { children, ...rest } = props;
    mockProviderProps.push(rest);

    return children ?? null;
  },
  useCounts: (...args: unknown[]) => mockUseCounts(...args),
}));

const config = { NovuApplicationId: 'app-id', NovuBackendApiUrl: 'https://novu-api.test', NovuSocketUrl: 'wss://novu-ws.test' };

let ctx: TestContext;

beforeEach(() => {
  mockProviderProps.length = 0;
  selectVariant('responder');
  ctx = configureForTest();
});

/** A session from a server that has the Dispatch app's own subscriber (Core sends `NovuDispatchSubscriberHash`). */
const sessionWithDispatchHash = (hash: string | null = 'hash-dispatch'): NotificationsSession => {
  const session = defaultSession();

  return { ...session, rights: { ...session.rights, NovuDispatchSubscriberHash: hash } };
};

/** The inbox the variant's own manifest (push subject and `Source`) opens. */
const resolveForVariant = (variant: VariantId, session: NotificationsSession | null): NovuInboxConfig => {
  selectVariant(variant);

  return resolveNovuInboxConfig({ subject: getPushSubjectKind(), source: getPushSource(), session, unitId: '12', unitSubscriberHash: 'hash-unit', unitHashSettled: true, config });
};

describe('subscriber ids and hashes per variant', () => {
  it.each([
    ['responder', 'DEPT_User_user-1', 'hash-user'],
    ['dispatch', 'DEPT_Dispatch_User_user-1', 'hash-dispatch'],
    ['bigboard', 'DEPT_User_user-1', 'hash-user'],
    ['ic', 'DEPT_IC_User_user-1', 'hash-ic'],
    ['unit', 'DEPT_Unit_12', 'hash-unit'],
  ] as const)('%s opens %s with its hash', (variant, subscriberId, subscriberHash) => {
    expect(resolveForVariant(variant, sessionWithDispatchHash())).toEqual({ ready: true, subscriberId, subscriberHash, applicationIdentifier: 'app-id', apiUrl: 'https://novu-api.test', socketUrl: 'wss://novu-ws.test' });
  });

  // Core before the Dispatch app's own subscriber: Dispatch devices and every Dispatch push are still on the user
  // subscriber, so the Dispatch inbox stays there, with the user hash. No other app changes either way.
  it.each([
    ['responder', 'DEPT_User_user-1', 'hash-user'],
    ['dispatch', 'DEPT_User_user-1', 'hash-user'],
    ['bigboard', 'DEPT_User_user-1', 'hash-user'],
    ['ic', 'DEPT_IC_User_user-1', 'hash-ic'],
    ['unit', 'DEPT_Unit_12', 'hash-unit'],
  ] as const)('%s opens %s on a server without NovuDispatchSubscriberHash', (variant, subscriberId, subscriberHash) => {
    expect(resolveForVariant(variant, defaultSession())).toMatchObject({ ready: true, subscriberId, subscriberHash });
  });

  it('opens the Dispatch inbox without a hash on a server that has the Dispatch subscriber but no Novu secret', () => {
    const resolved = resolveForVariant('dispatch', sessionWithDispatchHash(null));
    expect(resolved).toMatchObject({ ready: true, subscriberId: 'DEPT_Dispatch_User_user-1' });
    expect(resolved.subscriberHash).toBeUndefined();
  });

  it('keeps the Dispatch inbox on the user subscriber, without a hash, when the rights are missing', () => {
    const resolved = resolveForVariant('dispatch', { ...defaultSession(), rights: null });
    expect(resolved).toMatchObject({ ready: true, subscriberId: 'DEPT_User_user-1' });
    expect(resolved.subscriberHash).toBeUndefined();
  });

  it('gives only a user subject with the Dispatch Source the Dispatch subscriber', () => {
    const rights = { NovuSubscriberHash: 'u', NovuDispatchSubscriberHash: 'd' };
    expect(DISPATCH_PUSH_SOURCE).toBe('Dispatch');
    expect(resolveNovuSubscriberKind('user', 'Dispatch', rights)).toBe('dispatchUser');
    expect(resolveNovuSubscriberKind('user', 'Dispatch', { NovuDispatchSubscriberHash: null })).toBe('dispatchUser');
    expect(resolveNovuSubscriberKind('user', 'Dispatch', { NovuSubscriberHash: 'u' })).toBe('user');
    expect(resolveNovuSubscriberKind('user', 'Dispatch', null)).toBe('user');
    expect(resolveNovuSubscriberKind('user', undefined, rights)).toBe('user');
    expect(resolveNovuSubscriberKind('user', 'dispatch', rights)).toBe('user');
    expect(resolveNovuSubscriberKind('icUser', 'Dispatch', rights)).toBe('icUser');
    expect(resolveNovuSubscriberKind('unit', undefined, rights)).toBe('unit');
    expect(resolveNovuSubscriberKind('none', 'Dispatch', rights)).toBe('none');
  });

  it('builds nothing without the parts, or for a variant without a subject', () => {
    expect(buildNovuSubscriberId('user', { departmentCode: '', userId: 'u' })).toBeNull();
    expect(buildNovuSubscriberId('user', { departmentCode: 'D', userId: null })).toBeNull();
    expect(buildNovuSubscriberId('dispatchUser', { departmentCode: 'D', userId: ' ' })).toBeNull();
    expect(buildNovuSubscriberId('unit', { departmentCode: 'D', userId: 'u', unitId: '' })).toBeNull();
    expect(buildNovuSubscriberId('none', { departmentCode: 'D', userId: 'u' })).toBeNull();
    expect(buildNovuSubscriberId('dispatchUser', { departmentCode: 'D', userId: 'u' })).toBe('D_Dispatch_User_u');
  });

  it('picks the hash that matches the subscriber', () => {
    const rights = { NovuSubscriberHash: 'u', NovuICSubscriberHash: 'ic', NovuDispatchSubscriberHash: 'd' };
    expect(selectNovuSubscriberHash('user', { rights })).toBe('u');
    expect(selectNovuSubscriberHash('dispatchUser', { rights })).toBe('d');
    expect(selectNovuSubscriberHash('icUser', { rights })).toBe('ic');
    expect(selectNovuSubscriberHash('unit', { rights, unitSubscriberHash: 'unit' })).toBe('unit');
    expect(selectNovuSubscriberHash('user', { rights: { NovuSubscriberHash: '' } })).toBeUndefined();
    expect(selectNovuSubscriberHash('dispatchUser', { rights: { NovuSubscriberHash: 'u', NovuDispatchSubscriberHash: null } })).toBeUndefined();
    expect(selectNovuSubscriberHash('none', { rights })).toBeUndefined();
  });

  it('opens without a hash on an older server that sends none', () => {
    const resolved = resolveNovuInboxConfig({ subject: 'user', session: { ...defaultSession(), rights: null }, config });
    expect(resolved.ready).toBe(true);
    expect(resolved.subscriberHash).toBeUndefined();
  });
});

describe('placeholders', () => {
  it.each([
    ['no config', { config: null }],
    ['no socket url', { config: { ...config, NovuSocketUrl: '' } }],
    ['signed out', { session: null }],
    ['unit hash not settled', { subject: 'unit' as const, unitId: '12', unitHashSettled: false }],
    ['no unit', { subject: 'unit' as const, unitId: null, unitHashSettled: true }],
  ])('uses placeholder credentials with %s', (_label, overrides) => {
    expect(resolveNovuInboxConfig({ subject: 'user', session: defaultSession(), config, ...overrides })).toEqual(NOVU_PLACEHOLDER_CONFIG);
  });

  it('honours the web enablement flag', () => {
    expect(isNovuInboxEnabled({ isWeb: false, enableOnWeb: false })).toBe(true);
    expect(isNovuInboxEnabled({ isWeb: true })).toBe(true);
    expect(isNovuInboxEnabled({ isWeb: true, enableOnWeb: false })).toBe(false);
    expect(resolveNovuInboxConfig({ subject: 'user', session: defaultSession(), config, isWeb: true, enableOnWeb: false }).ready).toBe(false);
  });
});

describe('inbox items', () => {
  it.each([
    [{ eventCode: 'C1234' }, { kind: 'call', id: '1234' }],
    [{ eventCode: 'C:1234' }, { kind: 'call', id: '1234' }],
    [{ eventCode: 't:abc' }, { kind: 'chat', id: 'abc', chatType: 'direct' }],
    [{ eventCode: 'g:abc' }, { kind: 'chat', id: 'abc', chatType: 'group' }],
    [{ eventCode: 'M77' }, { kind: 'message', id: '77' }],
    [{ eventId: 'NWO:5' }, { kind: 'workOrder', id: '5' }],
    // Dispatcher desk pushes, on the Dispatch app's own subscriber (Core DispatcherDeskNotifier ItemCode / BreakCode).
    [{ eventCode: 'DQ:41' }, { kind: 'deskItem', id: '41' }],
    [{ eventCode: 'DB:7' }, { kind: 'deskBreak', id: '7' }],
  ])('points %p at %p', (data, target) => {
    expect(inboxItemTarget({ data })).toEqual(target);
  });

  it.each([{ data: null }, { data: {} }, { data: { eventCode: 'C:1/2' } }, { data: { eventCode: 'M0' } }, { data: { eventCode: 5 } }, null])('points %p nowhere', (item) => {
    expect(inboxItemTarget(item)).toBeNull();
  });

  it('opens an inbox item through the variant resolver', async () => {
    await expect(openInboxItem({ data: { eventCode: 'C:9' }, subject: 'Call', body: 'Fire' })).resolves.toBe(true);
    expect(ctx.resolveRoute).toHaveBeenCalledWith({ kind: 'call', id: '9' });
    await expect(openInboxItem({ data: {} })).resolves.toBe(false);
  });
});

describe('NotificationsInboxProvider', () => {
  it('stays mounted with placeholders, then receives the real credentials without remounting the children', async () => {
    let mounts = 0;

    const Child = (): null => {
      useEffect(() => {
        mounts += 1;
      }, []);

      return null;
    };

    const children = createElement(Child);
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(createElement(NotificationsInboxProvider, { config: NOVU_PLACEHOLDER_CONFIG }, children));
    });
    expect(mockProviderProps.at(-1)).toEqual({ subscriber: '', applicationIdentifier: '', apiUrl: '', socketUrl: '' });

    const ready: NovuInboxConfig = { ready: true, subscriberId: 'DEPT_User_u', subscriberHash: 'h', applicationIdentifier: 'app', apiUrl: 'https://api', socketUrl: 'wss://ws' };
    await act(async () => {
      renderer.update(createElement(NotificationsInboxProvider, { config: ready }, children));
    });
    expect(mockProviderProps.at(-1)).toEqual({ subscriber: 'DEPT_User_u', subscriberHash: 'h', applicationIdentifier: 'app', apiUrl: 'https://api', socketUrl: 'wss://ws' });
    expect(mounts).toBe(1);
    act(() => renderer.unmount());
  });

  it('renders the children alone when Novu is off for the platform', async () => {
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(createElement(NotificationsInboxProvider, { config: NOVU_PLACEHOLDER_CONFIG, enabled: false }));
    });
    expect(mockProviderProps).toHaveLength(0);
    act(() => renderer.unmount());
  });
});

describe('hooks', () => {
  let renderer: ReactTestRenderer | null = null;
  let latest: NovuInboxConfig | null = null;
  let latestHash: { settled: boolean; subscriberHash: string | undefined } | null = null;

  function ConfigHarness(props: UseNovuInboxConfigInput): null {
    latest = useNovuInboxConfig(props);

    return null;
  }

  function HashHarness({ unitId }: { unitId: string | null }): null {
    latestHash = useUnitSubscriberHash(unitId);

    return null;
  }

  let latestUnread: number | null = null;

  function UnreadHarness(): null {
    latestUnread = useInboxUnreadCount();

    return null;
  }

  const render = async (element: ReturnType<typeof createElement>) => {
    await act(async () => {
      if (renderer) renderer.update(element);
      else renderer = create(element);
    });
    await act(async () => flushAll());
  };

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = null;
    latest = null;
    latestHash = null;
    latestUnread = null;
    jest.useRealTimers();
  });

  it('counts unread inbox items with one filter list across renders, 0 until Novu answers', async () => {
    mockUseCounts.mockReturnValue({ counts: undefined, isLoading: true, isFetching: true });
    await render(createElement(UnreadHarness));

    expect(latestUnread).toBe(0);

    mockUseCounts.mockReturnValue({ counts: [{ count: 12, filter: { read: false } }], isLoading: false, isFetching: false });
    await render(createElement(UnreadHarness));

    expect(latestUnread).toBe(12);
    expect(mockUseCounts.mock.calls[0]?.[0]).toEqual({ filters: [{ read: false }] });
    expect(mockUseCounts.mock.calls.at(-1)?.[0].filters).toBe(mockUseCounts.mock.calls[0]?.[0].filters);
  });

  it('fetches the unit hash and opens the unit inbox with it (Unit)', async () => {
    selectVariant('unit');
    ctx.api.respond.mockResolvedValueOnce({ Data: { UnitId: '12', SubscriberHash: 'hash-12' }, Status: 'success' });
    await render(createElement(ConfigHarness, { session: defaultSession(), config, unitId: '12' }));
    expect(ctx.api.requests[0]).toMatchObject({ method: 'GET', url: '/Inbox/GetUnitSubscriberHash?unitId=12' });
    expect(latest).toMatchObject({ ready: true, subscriberId: 'DEPT_Unit_12', subscriberHash: 'hash-12' });
  });

  it("opens Dispatch's own inbox from its manifest Source, moving there once the rights carry its hash (Dispatch)", async () => {
    selectVariant('dispatch');
    await render(createElement(ConfigHarness, { session: defaultSession(), config }));
    expect(latest).toMatchObject({ ready: true, subscriberId: 'DEPT_User_user-1', subscriberHash: 'hash-user' });
    await render(createElement(ConfigHarness, { session: sessionWithDispatchHash(), config }));
    expect(latest).toMatchObject({ ready: true, subscriberId: 'DEPT_Dispatch_User_user-1', subscriberHash: 'hash-dispatch' });
  });

  it('keeps the last good credentials while a refresh briefly drops the config, and forgets them at sign-out', async () => {
    await render(createElement(ConfigHarness, { session: defaultSession(), config }));
    expect(latest?.ready).toBe(true);
    await render(createElement(ConfigHarness, { session: defaultSession(), config: null }));
    expect(latest).toMatchObject({ ready: true, subscriberId: 'DEPT_User_user-1' });
    await render(createElement(ConfigHarness, { session: null, config: null }));
    expect(latest).toEqual(NOVU_PLACEHOLDER_CONFIG);
  });

  it('settles without a hash at once when the server definitively refuses (older server)', async () => {
    ctx.api.respond.mockRejectedValueOnce(new ApiError({ kind: 'http', status: 404 }));
    await render(createElement(HashHarness, { unitId: '12' }));
    expect(latestHash).toEqual({ settled: true, subscriberHash: undefined });
    expect(ctx.api.requests).toHaveLength(1);
  });

  it('retries a lookup without an answer and settles after a few attempts', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate'] });
    ctx.api.respond.mockRejectedValue(new Error('Network Error'));
    await render(createElement(HashHarness, { unitId: '12' }));
    expect(latestHash?.settled).toBe(false);

    for (let i = 0; i < SUBSCRIBER_HASH_ATTEMPTS_BEFORE_SETTLING; i++) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(60_000);
      });
    }

    expect(latestHash?.settled).toBe(true);
    expect(ctx.api.requests.length).toBeGreaterThanOrEqual(SUBSCRIBER_HASH_ATTEMPTS_BEFORE_SETTLING);
  });
});
