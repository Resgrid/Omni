import {
  acknowledgeProtocol,
  ApiError,
  getActiveCalls,
  getCall,
  getCallLocationHistory,
  getFireWatch,
  getMyFireWatches,
  getMyProtocolAcknowledgments,
  recordFireWatchRound,
  saveCall,
  saveInventoryCount,
} from '@resgrid/api';
import type { CallResultData, FireWatchRoundInput, InventoryCountDetail } from '@resgrid/models';
import { FireWatchObservation, FireWatchRoundMethod } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { useCallsStore } from '../calls/calls-store';
import { type DataSessionScope, type DataStepUpRequirement, setDataStepUp } from '../core/runtime';
import { useFireProtectionStore } from '../fire-protection/fire-protection-store';
import { useInventoryStore } from '../inventory/inventory-store';
import { ALL_DATA_OUTBOX_HANDLERS } from '../offline-scope/register';
import { useProtocolAcknowledgmentsStore } from '../protocols/protocol-acknowledgments-store';
import { createDataTestRuntime, type DataTestRuntime, flush, httpError, ok, scopeA } from './helpers';

jest.mock('@resgrid/api', () => ({
  ...jest.requireActual('@resgrid/api'),
  saveCall: jest.fn(),
  getCall: jest.fn(),
  getCallLocationHistory: jest.fn(),
  getActiveCalls: jest.fn(),
  saveInventoryCount: jest.fn(),
  recordFireWatchRound: jest.fn(),
  getFireWatch: jest.fn(),
  getMyFireWatches: jest.fn(),
  acknowledgeProtocol: jest.fn(),
  getMyProtocolAcknowledgments: jest.fn(),
}));

/**
 * A write already out when the member signs out or switches department still settles. Its answer must change nothing the
 * next session holds: no earlier session's rows, no reads of its ids, no refusal state or step-up sheet (the outbox skips the
 * handler's afterAck, refresh and rollback; a handler that writes inside `send`, or after awaiting in afterAck, checks itself).
 */
const nextSession: DataSessionScope = { server: 'https://api.resgrid.com', departmentId: 2, userId: 'user-b' };

let runtime: DataTestRuntime;

/** What sign-out or a department switch does to the data layer: another session (or none), and every store reset. */
async function switchSession(next: DataSessionScope | null): Promise<void> {
  runtime.setScope(next);

  for (const reset of defaultResetRegistry.getStoreResets().values()) await reset('department-switch');
}

// SAFETY: a test double of a call; the calls store reads only these fields.
const call = (CallId: string): CallResultData => ({ CallId, Name: `Call ${CallId}`, State: 0, Number: `26-${CallId}`, LoggedOnUtc: '2026-10-31T11:00:00Z' }) as CallResultData;

const request = { name: 'Structure fire', nature: 'Smoke showing', priority: 2, latitude: 39.1, longitude: -104.8, address: '1 Main St' };

beforeEach(async () => {
  jest.clearAllMocks();
  // SAFETY: a v4 list envelope; the store reads only Data and Status.
  jest.mocked(getActiveCalls).mockResolvedValue(ok([]) as never);
  // SAFETY: a v4 envelope; the handler reads only Data.Calls.
  jest.mocked(getCallLocationHistory).mockResolvedValue(ok({ Calls: [] }) as never);
  // SAFETY: a v4 list envelope; the store reads only Data and Status.
  jest.mocked(getMyFireWatches).mockResolvedValue(ok([]) as never);
  // SAFETY: a v4 list envelope; the store reads only Data and Status.
  jest.mocked(getMyProtocolAcknowledgments).mockResolvedValue(ok([]) as never);
  runtime = await createDataTestRuntime({ variant: 'unit', handlers: ALL_DATA_OUTBOX_HANDLERS, scope: scopeA });
  await switchSession(scopeA);
});

afterEach(() => setDataStepUp(null));

describe('a late outbox answer after the session changed', () => {
  it('a queued call delivered after the switch is neither shown nor read back in the next session', async () => {
    runtime.connectivity.setOnline(false);
    const queued = await useCallsStore.getState().createCall(request);

    jest.mocked(saveCall).mockImplementation(async () => {
      await switchSession(nextSession);

      // SAFETY: a SaveCall success envelope; the handler reads only Id and Status.
      return { Id: '500', Status: 'success' } as never;
    });
    runtime.connectivity.setOnline(true);

    await expect(runtime.outbox.drain()).resolves.toMatchObject({ sent: [queued.id] });
    await flush();

    expect(getCall).not.toHaveBeenCalled();
    expect(getActiveCalls).not.toHaveBeenCalled();
    expect(useCallsStore.getState()).toMatchObject({ syncedCalls: {}, queuedCalls: {}, calls: [] });
  });

  it('a call read back while the session changes is not applied to the next session', async () => {
    // SAFETY: a SaveCall success envelope; the handler reads only Id and Status.
    jest.mocked(saveCall).mockResolvedValue({ Id: '501', Status: 'success' } as never);
    jest.mocked(getCall).mockImplementation(async () => {
      await switchSession(nextSession);

      // SAFETY: a GetCall envelope around the test call; the handler reads only Data.
      return ok(call('501')) as never;
    });

    await expect(useCallsStore.getState().createCall(request)).resolves.toMatchObject({ outcome: 'sent' });
    await flush();

    expect(getActiveCalls).not.toHaveBeenCalled();
    expect(useCallsStore.getState()).toMatchObject({ syncedCalls: {}, calls: [] });
  });

  it("an inventory count answered after the switch leaves the earlier session's count out of the store", async () => {
    const detail: InventoryCountDetail = { Count: { Id: 'count-1', Revision: 2, Status: 1 }, Lines: [] };

    jest.mocked(saveInventoryCount).mockImplementation(async () => {
      await switchSession(nextSession);

      // SAFETY: a v4 envelope around the saved count; the handler reads only Data and Status.
      return ok(detail) as never;
    });

    await expect(useInventoryStore.getState().saveCount('count-1', { Id: 'count-1' })).resolves.toMatchObject({ outcome: 'sent' });

    expect(useInventoryStore.getState().countsById).toEqual({});
  });

  it("a fire watch round refused after the switch starts no read of the earlier session's watch", async () => {
    const round: FireWatchRoundInput = {
      WatchId: 'w1',
      RequestId: '11111111-1111-4111-8111-111111111111',
      Method: FireWatchRoundMethod.Attestation,
      Observation: FireWatchObservation.AllClear,
      LabelCodes: [],
      CheckpointIds: [],
      DeviceRecordedOn: new Date(runtime.clock.now()).toISOString(),
      RecordedOffline: false,
    };

    jest.mocked(recordFireWatchRound).mockImplementation(async () => {
      await switchSession(nextSession);

      throw httpError(403);
    });

    await expect(useFireProtectionStore.getState().recordRound(round)).resolves.toMatchObject({ outcome: 'rejected' });
    await flush();

    expect(getFireWatch).not.toHaveBeenCalled();
    expect(getMyFireWatches).not.toHaveBeenCalled();
    expect(useFireProtectionStore.getState().queuedRounds).toEqual({});
    // Kept, dead-lettered, for the member who recorded it.
    expect(await runtime.rows()).toEqual([expect.objectContaining({ id: round.RequestId, state: 'dead', scopeUserId: 'user-a' })]);
  });

  it('a signing refused for a step-up after the switch neither holds it in the next session nor opens its sheet', async () => {
    const requirement: DataStepUpRequirement = { area: 'acknowledgments', required: true, allowedMethods: ['mfa'], usableMethods: ['mfa'], mfaMethods: ['totp'], windowMinutes: 15, canComplete: true };
    const requestStepUp = jest.fn(async () => true);

    setDataStepUp({ requirementOf: (error) => (error instanceof ApiError && error.problemType === 'step_up_required' ? requirement : null), request: requestStepUp, onVerified: () => () => undefined });
    runtime.connectivity.setOnline(false);
    await expect(useProtocolAcknowledgmentsStore.getState().acknowledge(31, 'hash')).resolves.toEqual({ kind: 'queued' });

    jest.mocked(acknowledgeProtocol).mockImplementation(async () => {
      await switchSession(nextSession);

      throw new ApiError({ kind: 'http', status: 403, problemType: 'step_up_required' });
    });
    // A replay long after the tap: the sheet would be asked for in the background.
    runtime.clock.advance(5 * 60 * 1000);
    runtime.connectivity.setOnline(true);
    await runtime.outbox.drain();
    await flush();

    expect(requestStepUp).not.toHaveBeenCalled();
    expect(useProtocolAcknowledgmentsStore.getState().held).toEqual([]);
    // Still waiting for its own member (a step-up hold is never dead-lettered).
    expect(await runtime.rows()).toEqual([expect.objectContaining({ type: 'protocols.acknowledge', state: 'failed', scopeUserId: 'user-a' })]);
  });
});
