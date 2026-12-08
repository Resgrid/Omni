import * as api from '@resgrid/api';
import type { MyRecallResultData, RecallConsoleResultData, RecallResultData, StartRecallInput } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, httpError, networkError, ok } from '../../__tests__/helpers';
import { RECALL_LIST_DAYS, recallFailureCode, recallToken, useRecallsStore } from '../recalls-store';

jest.mock('@resgrid/api', () => {
  const actual = jest.requireActual('@resgrid/api');

  return {
    ...actual,
    getMyRecalls: jest.fn(),
    getRecalls: jest.fn(),
    getRecall: jest.fn(),
    startRecall: jest.fn(),
    startDeploymentPoll: jest.fn(),
    closeRecall: jest.fn(),
    respondToRecall: jest.fn(),
  };
});

const recall = (overrides: Partial<RecallResultData> = {}): RecallResultData => ({
  RecallId: 12,
  Kind: 0,
  Status: 0,
  Message: 'Structure fire, all off-duty report',
  ReportTo: 'Station 1',
  RoleIds: [],
  Channels: 1,
  IncludeOnDuty: false,
  Recipients: 20,
  StartedOn: '2026-12-07T12:00:00Z',
  ...overrides,
});

const mine = (overrides: Partial<MyRecallResultData> = {}): MyRecallResultData => ({ Recall: recall(), Answer: 0, Token: 'feedbeef00112233445566778899aabb', ...overrides });

const headcount = (overrides: Partial<RecallConsoleResultData> = {}): RecallConsoleResultData => ({
  Recall: recall(),
  Headcount: { Recipients: 20, Coming: 4, Cant: 2, Pending: 14, NoAnswer: 0, NotReached: 0, Unsent: 0, Needed: 6, Short: 2 },
  RoleNames: [],
  Responses: [],
  ...overrides,
});

const input: StartRecallInput = { Message: 'Structure fire', ReportTo: 'Station 1', RoleIds: [], Channels: 1, IncludeOnDuty: false };

const reset = async () => defaultResetRegistry.getStoreResets().get('data.recalls')?.('logout');

beforeEach(async () => {
  jest.clearAllMocks();
  await createDataTestRuntime({ variant: 'responder' });
  await reset();
});

describe('recalls store: my recalls and answers', () => {
  it('reads my recalls (recall is available), and hides everything when they answer 404', async () => {
    jest.mocked(api.getMyRecalls).mockResolvedValueOnce(ok([mine()]));
    await useRecallsStore.getState().fetchMyRecalls();
    expect(useRecallsStore.getState()).toMatchObject({ availability: 'available', myRecalls: [{ Token: 'feedbeef00112233445566778899aabb' }] });

    jest.mocked(api.getMyRecalls).mockRejectedValueOnce(httpError(404));
    await useRecallsStore.getState().fetchMyRecalls({ bypassCache: true });
    expect(useRecallsStore.getState()).toMatchObject({ availability: 'unavailable', myRecalls: null });
  });

  it('answers Coming with an ETA by push token, Can’t come by recall id (no ETA), and reads my recalls again', async () => {
    jest.mocked(api.respondToRecall).mockResolvedValueOnce(ok({ Recorded: true, ErrorCode: '', RecallId: 12, Kind: 0, ReportTo: 'Station 1' }));
    jest.mocked(api.getMyRecalls).mockResolvedValue(ok([mine({ Answer: 1, EtaMinutes: 15 })]));
    expect(await useRecallsStore.getState().respond({ token: 'RC:FEEDBEEF' }, true, 15)).toEqual({ recorded: true, error: null, recallId: 12, kind: 0, reportTo: 'Station 1' });
    expect(api.respondToRecall).toHaveBeenLastCalledWith(expect.anything(), { Token: 'FEEDBEEF', Coming: true, EtaMinutes: 15 });
    expect(api.getMyRecalls).toHaveBeenCalledTimes(1);

    jest.mocked(api.respondToRecall).mockResolvedValueOnce({ Data: { Recorded: false, ErrorCode: 'recall_closed', RecallId: 12, Kind: 0 }, Status: 'failure' });
    expect(await useRecallsStore.getState().respond({ recallId: 12 }, false, 30)).toMatchObject({ recorded: false, error: 'recall_closed' });
    expect(api.respondToRecall).toHaveBeenLastCalledWith(expect.anything(), { RecallId: 12, Coming: false, EtaMinutes: null });
  });

  it('says when no answer came, and when recall went off', async () => {
    jest.mocked(api.respondToRecall).mockRejectedValueOnce(networkError());
    expect((await useRecallsStore.getState().respond({ recallId: 12 }, true)).error).toBe('network');
    expect(api.getMyRecalls).not.toHaveBeenCalled();

    jest.mocked(api.respondToRecall).mockRejectedValueOnce(httpError(404));
    expect((await useRecallsStore.getState().respond({ recallId: 12 }, true)).error).toBe('unavailable');
    expect(useRecallsStore.getState().availability).toBe('unavailable');
  });

  it('reads codes and tokens as Core sends them', () => {
    expect(recallFailureCode('no_recipients')).toBe('no_recipients');
    expect(recallFailureCode('')).toBe('unknown');
    expect(recallToken(' rc:ABC ')).toBe('ABC');
  });
});

describe('recalls store: the list, the console, start and close', () => {
  it('reads the last 30 days of recalls, and leaves the list unread without Start Recall (403)', async () => {
    jest.mocked(api.getRecalls).mockResolvedValueOnce(ok([recall()]));
    await useRecallsStore.getState().fetchRecalls();
    expect(api.getRecalls).toHaveBeenCalledWith(expect.anything(), { days: RECALL_LIST_DAYS });
    expect(useRecallsStore.getState().recalls).toHaveLength(1);

    await reset();
    jest.mocked(api.getRecalls).mockRejectedValueOnce(httpError(403));
    expect(await useRecallsStore.getState().fetchRecalls()).toBeNull();
    expect(useRecallsStore.getState().errors.recalls?.code).toBe('forbidden');
    expect(useRecallsStore.getState().availability).toBe('unknown');
  });

  it('reads a console, and again quietly while it is open', async () => {
    jest.mocked(api.getRecall).mockResolvedValue(ok(headcount()));
    await useRecallsStore.getState().fetchConsole(12);
    expect(api.getRecall).toHaveBeenCalledWith(expect.anything(), { recallId: 12 });
    expect(useRecallsStore.getState().consolesById['12']?.Headcount.Short).toBe(2);

    // A cached console is not read again unless asked; the refresh reads it without the loading flag.
    await useRecallsStore.getState().fetchConsole(12);
    expect(api.getRecall).toHaveBeenCalledTimes(1);
    await useRecallsStore.getState().fetchConsole(12, { silent: true });
    expect(api.getRecall).toHaveBeenCalledTimes(2);
  });

  it('marks a console the server does not find as missing', async () => {
    jest.mocked(api.getRecall).mockRejectedValueOnce(httpError(404));
    jest.mocked(api.getMyRecalls).mockResolvedValueOnce(ok([]));
    expect(await useRecallsStore.getState().fetchConsole(99)).toBeNull();
    expect(useRecallsStore.getState().missingIds).toEqual({ '99': true });
    expect(api.getMyRecalls).toHaveBeenCalled();
  });

  it('starts a recall and reads my recalls and the list again; a refusal carries Core’s code', async () => {
    jest.mocked(api.getRecalls).mockResolvedValue(ok([recall()]));
    jest.mocked(api.getMyRecalls).mockResolvedValue(ok([]));
    await useRecallsStore.getState().fetchRecalls();

    jest.mocked(api.startRecall).mockResolvedValueOnce(ok({ Success: true, ErrorCode: '', RecallId: 13, Recipients: 20, Sent: 5 }));
    expect(await useRecallsStore.getState().startRecall(input)).toEqual({ success: true, error: null, recallId: 13, recipients: 20, sent: 5 });
    expect(api.startRecall).toHaveBeenCalledWith(expect.anything(), input);
    expect(api.getRecalls).toHaveBeenCalledTimes(2);
    expect(api.getMyRecalls).toHaveBeenCalledTimes(1);

    jest.mocked(api.startRecall).mockResolvedValueOnce({ Data: { Success: false, ErrorCode: 'no_recipients', Recipients: 0, Sent: 0 }, Status: 'failure' });
    expect(await useRecallsStore.getState().startRecall(input)).toMatchObject({ success: false, error: 'no_recipients' });

    jest.mocked(api.startDeploymentPoll).mockResolvedValueOnce(ok({ Success: true, ErrorCode: '', RecallId: 14, Recipients: 8, Sent: 8 }));
    expect(await useRecallsStore.getState().startDeploymentPoll({ ...input, DeploymentId: 'dep-1' })).toMatchObject({ success: true, recallId: 14 });
  });

  it('closes a recall with a stand-down and reads its console again', async () => {
    jest.mocked(api.getRecall).mockResolvedValue(ok(headcount()));
    jest.mocked(api.getMyRecalls).mockResolvedValue(ok([]));
    await useRecallsStore.getState().fetchConsole(12);

    jest.mocked(api.closeRecall).mockResolvedValueOnce(ok({ Success: true, ErrorCode: '', RecallId: 12, Recipients: 0, Sent: 3 }));
    expect(await useRecallsStore.getState().closeRecall(12, true)).toMatchObject({ success: true, recallId: 12 });
    expect(api.closeRecall).toHaveBeenCalledWith(expect.anything(), { RecallId: 12, StandDown: true });
    expect(api.getRecall).toHaveBeenCalledTimes(2);

    // A recall the server does not find answers 404: not found, and My recalls says whether recall itself is still on.
    jest.mocked(api.closeRecall).mockRejectedValueOnce(httpError(404));
    expect(await useRecallsStore.getState().closeRecall(99, false)).toMatchObject({ success: false, error: 'not_found' });
  });

  it('forgets recalls and consoles on sign-out', async () => {
    jest.mocked(api.getMyRecalls).mockResolvedValueOnce(ok([mine()]));
    jest.mocked(api.getRecall).mockResolvedValueOnce(ok(headcount()));
    await useRecallsStore.getState().fetchMyRecalls();
    await useRecallsStore.getState().fetchConsole(12);
    await reset();
    expect(useRecallsStore.getState()).toMatchObject({ availability: 'unknown', myRecalls: null, recalls: null, consolesById: {} });
  });
});
