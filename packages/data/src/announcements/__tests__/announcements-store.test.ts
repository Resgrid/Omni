import { acknowledgeAnnouncement, getActiveAnnouncements } from '@resgrid/api';
import type { VariantId } from '@resgrid/config';
import { type ActiveAnnouncementResultData, AnnouncementActionResult, GetActiveAnnouncementsResult } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, type DataTestRuntime, deferred, flush, httpError, networkError, persisted } from '../../__tests__/helpers';
import { selectCurrentAnnouncement, useAnnouncementsStore } from '../announcements-store';

jest.mock('@resgrid/api', () => ({ ...jest.requireActual('@resgrid/api'), getActiveAnnouncements: jest.fn(), acknowledgeAnnouncement: jest.fn() }));

const mockGet = jest.mocked(getActiveAnnouncements);
const mockAck = jest.mocked(acknowledgeAnnouncement);

const item = (AnnouncementId: string, extra: Partial<ActiveAnnouncementResultData> = {}): ActiveAnnouncementResultData => ({
  AnnouncementId,
  Revision: 1,
  Title: `T${AnnouncementId}`,
  Body: 'B',
  StartsOn: '2026-10-31T10:00:00Z',
  EndsOn: null,
  ...extra,
});

const listing = (...items: ActiveAnnouncementResultData[]) => Object.assign(new GetActiveAnnouncementsResult(), { Data: items, Status: 'success' });
const answer = (...items: ActiveAnnouncementResultData[]) => mockGet.mockResolvedValue(listing(...items));
const accept = () => mockAck.mockResolvedValue(Object.assign(new AnnouncementActionResult(), { Data: { Success: true, AnnouncementId: '1', ErrorCode: '' }, Status: 'success' }));

let runtime: DataTestRuntime;
const store = () => useAnnouncementsStore.getState();
const shown = () => selectCurrentAnnouncement(store(), runtime.clock.now())?.AnnouncementId ?? null;

const start = async (variant: VariantId = 'responder', online = true) => {
  runtime = await createDataTestRuntime({ variant, online });
};

beforeEach(async () => {
  jest.resetAllMocks();
  accept();
  await start();
  await defaultResetRegistry.getStoreResets().get('data.announcements')?.('logout');
});

describe('announcements store', () => {
  it('shows them one after another, the oldest first, and tells the server which revision was closed and when', async () => {
    answer(item('1', { Revision: 3 }), item('2'));
    await store().fetchActive();
    expect(shown()).toBe('1');

    await store().close({ AnnouncementId: '1', Revision: 3 }, { acknowledge: true });

    expect(shown()).toBe('2');
    expect(mockAck).toHaveBeenCalledWith(expect.anything(), { AnnouncementId: 1, Revision: 3, AcknowledgedOn: '2026-10-31T12:00:00.000Z' });
    expect(await runtime.rows()).toHaveLength(0);
  });

  it('closed offline: gone at once and after a restart, sent on reconnect with the time it was closed', async () => {
    answer(item('1'));
    await store().fetchActive();
    runtime.connectivity.setOnline(false);
    await store().close({ AnnouncementId: '1', Revision: 1 }, { acknowledge: true });

    expect(shown()).toBeNull();
    expect(mockAck).not.toHaveBeenCalled();
    expect(persisted(runtime.kv, 'omni-announcements-storage')?.state).toMatchObject({ closed: { '1': 1 }, announcements: [{ AnnouncementId: '1' }] });

    runtime.clock.advance(3_600_000);
    runtime.connectivity.setOnline(true);
    // The server still lists it until the queued acknowledgement arrives.
    await store().fetchActive();
    expect(shown()).toBeNull();

    await runtime.outbox.drain();
    expect(mockAck).toHaveBeenCalledWith(expect.anything(), { AnnouncementId: 1, Revision: 1, AcknowledgedOn: '2026-10-31T12:00:00.000Z' });
  });

  it('a new revision is shown again, and what the server stopped listing is forgotten', async () => {
    answer(item('1'));
    await store().fetchActive();
    await store().close({ AnnouncementId: '1', Revision: 1 }, { acknowledge: true });
    answer(item('1', { Revision: 2 }));
    await store().fetchActive();
    expect(shown()).toBe('1');

    answer();
    await store().fetchActive();
    expect(store()).toMatchObject({ announcements: [], closed: {} });
  });

  it('stops showing at its end, without asking the server', async () => {
    // Core may leave the zone off a UTC time.
    answer(item('1', { EndsOn: '2026-10-31T12:30:00' }));
    await store().fetchActive();
    expect(shown()).toBe('1');
    runtime.clock.advance(30 * 60_000);
    expect(shown()).toBeNull();
  });

  it('keeps what it had when the read fails; an older server without the feature has none', async () => {
    answer(item('1'));
    await store().fetchActive();
    mockGet.mockRejectedValue(networkError());
    await store().fetchActive();
    expect(shown()).toBe('1');

    mockGet.mockRejectedValue(httpError(404));
    await store().fetchActive();
    expect(shown()).toBeNull();
    expect(store().errors.active).toBeNull();
  });

  it.each([400, 403, 404, 405, 410, 422])('an acknowledgement refused with %i ends quietly, never in Pending sync', async (status) => {
    mockAck.mockRejectedValueOnce(httpError(status));
    await store().close({ AnnouncementId: '1', Revision: 1 }, { acknowledge: true });
    expect(await runtime.rows()).toHaveLength(0);
  });

  it('a server in trouble is tried again for as long as it takes', async () => {
    mockAck.mockRejectedValue(httpError(503));
    await store().close({ AnnouncementId: '2', Revision: 1 }, { acknowledge: true });

    for (let i = 0; i < 12; i++) {
      runtime.clock.advance(24 * 3_600_000);
      await runtime.outbox.drain();
    }

    expect(mockAck.mock.calls.length).toBeGreaterThan(10);
    accept();
    runtime.clock.advance(24 * 3_600_000);
    await runtime.outbox.drain();
    expect(await runtime.rows()).toHaveLength(0);
  });

  it('BigBoard: hidden without an acknowledgement when it closes itself, and a tap is still sent', async () => {
    await start('bigboard');
    answer(item('1'), item('2'));
    await store().fetchActive();
    await store().close({ AnnouncementId: '1', Revision: 1 }, { acknowledge: false });
    expect(shown()).toBe('2');
    expect(mockAck).not.toHaveBeenCalled();
    await store().close({ AnnouncementId: '2', Revision: 1 }, { acknowledge: true });
    expect(mockAck).toHaveBeenCalledTimes(1);
  });

  it('sign-out clears it and drops an answer still on its way', async () => {
    const pending = deferred<GetActiveAnnouncementsResult>();
    mockGet.mockReturnValue(pending.promise);
    const reading = store().fetchActive();
    await defaultResetRegistry.getStoreResets().get('data.announcements')?.('logout');
    pending.settle(listing(item('1')));
    await reading;
    await flush();
    expect(shown()).toBeNull();
  });
});
