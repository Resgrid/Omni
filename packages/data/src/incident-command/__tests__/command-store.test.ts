import {
  addIncidentNote,
  assignResource,
  closeCallWith,
  closeCommand,
  createAdHocUnit,
  establishCommand,
  getAdHocPersonnel,
  getAdHocUnits,
  getCommandBoard,
  getResourceIncidentView,
  getSyncBundle,
  moveResource,
  saveNode,
  saveObjective,
} from '@resgrid/api';
import { BaseV4Request, type CommandStructureNode, type IncidentCommandBoard, type ResourceAssignment } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, type DataTestRuntime, flush, httpError, networkError, notFound, ok, persisted, scopeA } from '../../__tests__/helpers';
import { setDataStorage } from '../../core/persist';
import type { DataSessionScope } from '../../core/runtime';
import { IC_EVENT, incidentOrderKey, RESOLVED_LOCAL_ID_RETENTION_MS, resolvedServerId, useCommandStore, withPendingLocalRows } from '../command-store';
import { useResourceViewStore } from '../resource-view-store';

jest.mock('@resgrid/api', () => ({
  ...jest.requireActual('@resgrid/api'),
  addIncidentNote: jest.fn(),
  createAdHocUnit: jest.fn(),
  establishCommand: jest.fn(),
  closeCommand: jest.fn(),
  moveResource: jest.fn(),
  assignResource: jest.fn(),
  closeCallWith: jest.fn(),
  getCommandBoard: jest.fn(),
  getAdHocUnits: jest.fn(),
  getAdHocPersonnel: jest.fn(),
  getSyncBundle: jest.fn(),
  saveNode: jest.fn(),
  saveObjective: jest.fn(),
  getResourceIncidentView: jest.fn(),
}));

const board = (callId: number, extra: Partial<IncidentCommandBoard> = {}): IncidentCommandBoard =>
  ({
    Command: { IncidentCommandId: `ic-${callId}`, CallId: callId },
    Nodes: [],
    Assignments: [],
    Objectives: [],
    Needs: [],
    Timers: [],
    Annotations: [],
    Accountability: [],
    Roles: [],
    ...extra,
  }) as unknown as IncidentCommandBoard;

/** A v4 success envelope as the API functions resolve it. */
const envelope = <T>(Data: T): BaseV4Request & { Data: T } => ({ ...new BaseV4Request(), Status: 'success', Data });

/** Unit u1 in lane n1 on call 7's board. */
const assignmentRow: ResourceAssignment = {
  ResourceAssignmentId: 'a1',
  IncidentCommandId: 'ic-7',
  DepartmentId: 1,
  CallId: 7,
  CommandStructureNodeId: 'n1',
  ResourceKind: 1,
  ResourceId: 'u1',
  AssignedByUserId: 'u0',
  AssignedOn: '2026-11-08T22:00:00Z',
  RequirementsWarning: false,
};

// SAFETY: the API mocks answer v4 envelopes with only the fields the store reads.
const answered = <T>(data: T): never => ok(data) as never;

// SAFETY: as above, for a call without a command (or a write whose command is gone).
const MISSING = notFound(null) as never;

let runtime: DataTestRuntime;

beforeEach(async () => {
  runtime = await createDataTestRuntime({ variant: 'ic' });
  jest.mocked(getAdHocUnits).mockResolvedValue(ok([]) as never);
  jest.mocked(getAdHocPersonnel).mockResolvedValue(ok([]) as never);

  for (const name of ['data.incident-command', 'data.resource-view']) await defaultResetRegistry.getStoreResets().get(name)?.('logout');
});

describe('incident command board (IC stores/command/*)', () => {
  it('establishes offline with a provisional board; the replay marks it established and refreshes', async () => {
    runtime.connectivity.setOnline(false);
    const result = await useCommandStore.getState().startCommand('7', 3);
    expect(result?.outcome).toBe('queued');
    expect(useCommandStore.getState().boards['7'].isProvisional).toBe(true);
    expect(useCommandStore.getState().activeCallId).toBe('7');

    jest.mocked(establishCommand).mockResolvedValue(ok({}) as never);
    jest.mocked(getCommandBoard).mockResolvedValue(ok(board(7)) as never);
    runtime.connectivity.setOnline(true);
    await runtime.outbox.drain();
    await flush();
    expect(establishCommand).toHaveBeenCalledWith(expect.anything(), { CallId: 7, CommandDefinitionId: 3 });
    expect(useCommandStore.getState().boards['7']).toMatchObject({ isProvisional: false, board: expect.objectContaining({ Command: expect.objectContaining({ IncidentCommandId: 'ic-7' }) }) });
  });

  describe('a command established on this device', () => {
    const addObjective = (name: string) =>
      useCommandStore.getState().dispatchCommandEvent(IC_EVENT.saveObjective, {
        callId: '7',
        resolveCommandId: true,
        body: { CallId: 7, Name: name },
        local: { collection: 'Objectives', idField: 'TacticalObjectiveId' },
      });

    // Dispatch looks the call up before it offers Establish, which leaves an entry without a board behind.
    it('is established after the call was looked up and had none', async () => {
      jest.mocked(getCommandBoard).mockResolvedValue(MISSING);
      await useCommandStore.getState().refreshBoard('7');
      expect(useCommandStore.getState().boards['7']).toMatchObject({ board: null, isProvisional: false });

      jest.mocked(establishCommand).mockResolvedValue(answered({ IncidentCommandId: 'ic-7', CallId: 7 }));
      jest.mocked(getCommandBoard).mockResolvedValue(answered(board(7)));
      expect((await useCommandStore.getState().startCommand('7'))?.outcome).toBe('sent');
      expect(establishCommand).toHaveBeenCalledTimes(1);
    });

    it('shows what is added offline, and keeps it when the server is asked and knows no command yet', async () => {
      runtime.connectivity.setOnline(false);
      await useCommandStore.getState().startCommand('7');
      await addObjective('Search floor 2');
      const objectives = () => useCommandStore.getState().boards['7'].board?.Objectives.map((objective) => objective.Name);
      expect(objectives()).toEqual(['Search floor 2']);
      expect(useCommandStore.getState().boards['7'].board?.Command).toMatchObject({ IncidentCommandId: '', CallId: 7, CurrentCommanderUserId: 'user-a' });

      jest.mocked(getCommandBoard).mockResolvedValue(MISSING);
      await useCommandStore.getState().refreshBoard('7');
      expect(objectives()).toEqual(['Search floor 2']);
    });

    it('is given up when the server refuses it, whether it says so with an error or with not_found', async () => {
      useCommandStore.setState({ boards: { '8': { callId: '8', board: board(8), adHocUnits: [], adHocPersonnel: [], isProvisional: false, lastRefreshed: 1 } } });
      jest.mocked(establishCommand).mockRejectedValueOnce(httpError(403));
      expect((await useCommandStore.getState().startCommand('7'))?.outcome).toBe('rejected');
      expect(useCommandStore.getState().boards['7']).toBeUndefined();
      expect(useCommandStore.getState().activeCallId).toBe('8');

      jest.mocked(establishCommand).mockResolvedValueOnce(MISSING);
      expect((await useCommandStore.getState().startCommand('7'))?.outcome).toBe('rejected');
      expect(useCommandStore.getState().boards['7']).toBeUndefined();
    });

    it('is given up when the member discards the queued establish', async () => {
      runtime.connectivity.setOnline(false);
      const started = await useCommandStore.getState().startCommand('7');
      await runtime.outbox.discard(started?.id ?? '', { confirmed: true });
      expect(useCommandStore.getState().boards).toEqual({});
      expect(useCommandStore.getState().activeCallId).toBeNull();
    });

    it('ended before it was sent, is saved with its log and closed on the server, and only then the call', async () => {
      runtime.connectivity.setOnline(false);
      await useCommandStore.getState().startCommand('7');
      await addObjective('Search floor 2');
      const ended = await useCommandStore.getState().endCommand('7', { closeCall: { type: 1 } });
      expect(ended.command?.outcome).toBe('queued');
      expect(useCommandStore.getState().boards).toEqual({});

      const order: string[] = [];

      const answer =
        <T>(name: string, data: T) =>
        async () => {
          order.push(name);

          return answered(data);
        };

      jest.mocked(establishCommand).mockImplementation(answer('establish', { IncidentCommandId: 'ic-7' }));
      jest.mocked(saveObjective).mockImplementation(answer('objective', { TacticalObjectiveId: 'o-1' }));
      jest.mocked(closeCommand).mockImplementation(answer('close command', {}));
      jest.mocked(closeCallWith).mockImplementation(answer('close call', {}));
      const own = board(7);
      jest.mocked(getCommandBoard).mockResolvedValue(answered({ ...own, Command: { ...own.Command, EstablishedByUserId: 'USER-A' } }));
      runtime.connectivity.setOnline(true);
      await runtime.outbox.drain();

      expect(order).toEqual(['establish', 'objective', 'close command', 'close call']);
      expect(closeCommand).toHaveBeenLastCalledWith(expect.anything(), { incidentCommandId: 'ic-7' });
      expect(await runtime.rows()).toEqual([]);
    });

    it('never closes the command another member had already taken, and says it was not closed', async () => {
      jest.mocked(closeCommand).mockClear();
      runtime.connectivity.setOnline(false);
      await useCommandStore.getState().startCommand('7');
      await useCommandStore.getState().endCommand('7');
      jest.mocked(establishCommand).mockResolvedValue(answered({ IncidentCommandId: 'ic-7' }));
      const theirs = board(7);
      jest.mocked(getCommandBoard).mockResolvedValue(answered({ ...theirs, Command: { ...theirs.Command, EstablishedByUserId: 'user-z' } }));
      runtime.connectivity.setOnline(true);
      await runtime.outbox.drain();

      expect(closeCommand).not.toHaveBeenCalled();
      expect((await runtime.rows())[0]).toMatchObject({ type: IC_EVENT.closeCommand, state: 'dead' });
    });
  });

  describe('creates sent again', () => {
    const track = () => useCommandStore.setState({ boards: { '7': { callId: '7', board: board(7), adHocUnits: [], adHocPersonnel: [], isProvisional: false, lastRefreshed: 1 } } });

    it('carry one id through every attempt, so a create whose answer was lost is saved once', async () => {
      track();
      jest.mocked(getCommandBoard).mockResolvedValue(answered(board(7)));
      jest
        .mocked(saveNode)
        .mockReset()
        .mockRejectedValueOnce(networkError())
        .mockResolvedValue(answered({ CommandStructureNodeId: 'n-1' }));

      const lane = await useCommandStore.getState().dispatchCommandEvent(IC_EVENT.saveNode, {
        callId: '7',
        resolveCommandId: true,
        body: { Name: 'Division A' },
        local: { collection: 'Nodes', idField: 'CommandStructureNodeId' },
      });

      runtime.clock.advance(60_000);
      await runtime.outbox.drain();
      expect(jest.mocked(saveNode).mock.calls.map(([, node]) => node.CommandStructureNodeId)).toEqual([lane.id, lane.id]);

      jest.mocked(createAdHocUnit).mockResolvedValue(answered({}));
      const unit = await useCommandStore.getState().dispatchCommandEvent(IC_EVENT.createAdHocUnit, { callId: '7', body: { CallId: 7, Name: 'Mutual aid 1' } });
      expect(createAdHocUnit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ IncidentAdHocUnitId: unit.id }));
    });

    it('keep the id an edited row already has', async () => {
      track();
      jest.mocked(getCommandBoard).mockResolvedValue(answered(board(7)));
      jest.mocked(saveObjective).mockResolvedValue(answered({ TacticalObjectiveId: 'o-1' }));
      await useCommandStore.getState().dispatchCommandEvent(IC_EVENT.saveObjective, { callId: '7', body: { TacticalObjectiveId: 'o-1', Name: 'Edited' } });
      expect(saveObjective).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ TacticalObjectiveId: 'o-1' }));
    });

    it('are refused, not lost, when the command was closed meanwhile (not_found)', async () => {
      track();
      jest.mocked(addIncidentNote).mockResolvedValue(MISSING);

      const note = await useCommandStore.getState().dispatchCommandEvent(IC_EVENT.addNote, {
        callId: '7',
        resolveCommandId: true,
        body: { Body: 'Knockdown' },
        local: { collection: 'Notes', idField: 'IncidentNoteId' },
      });

      expect(note.outcome).toBe('rejected');
      expect((await runtime.rows())[0]).toMatchObject({ id: note.id, state: 'dead' });
      // Core gives each note its own id: one sent from here would be ignored.
      expect(jest.mocked(addIncidentNote).mock.calls[0]?.[1]).not.toHaveProperty('IncidentNoteId');
    });
  });

  it('keeps optimistic rows across a refresh while their write is queued, and drops them once acknowledged', async () => {
    jest.mocked(getCommandBoard).mockResolvedValue(ok(board(7)) as never);
    useCommandStore.setState({ boards: { '7': { callId: '7', board: board(7), adHocUnits: [], adHocPersonnel: [], isProvisional: false, lastRefreshed: 1 } } });
    runtime.connectivity.setOnline(false);

    const result = await useCommandStore.getState().dispatchCommandEvent(IC_EVENT.saveObjective, {
      callId: '7',
      resolveCommandId: true,
      body: { CallId: 7, Name: 'Search floor 2', ObjectiveType: 1 },
      local: { collection: 'Objectives', idField: 'TacticalObjectiveId' },
    });

    expect(useCommandStore.getState().boards['7'].board?.Objectives).toEqual([expect.objectContaining({ TacticalObjectiveId: `local-${result.id}`, Name: 'Search floor 2' })]);
    expect((await runtime.rows())[0]).toMatchObject({ orderKey: incidentOrderKey('7') });

    runtime.connectivity.setOnline(true);
    jest.mocked(saveObjective).mockRejectedValueOnce(httpError(503));
    await runtime.outbox.drain();
    await useCommandStore.getState().refreshBoard('7');
    expect(useCommandStore.getState().boards['7'].board?.Objectives).toHaveLength(1);

    jest.mocked(saveObjective).mockResolvedValue(ok({ TacticalObjectiveId: 'obj-1' }) as never);
    jest.mocked(getCommandBoard).mockResolvedValue(ok(board(7, { Objectives: [{ TacticalObjectiveId: 'obj-1', Name: 'Search floor 2' }] as never })) as never);
    runtime.clock.advance(60_000);
    await runtime.outbox.drain();
    await flush();
    expect(saveObjective).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ IncidentCommandId: 'ic-7', Name: 'Search floor 2' }));
    expect(useCommandStore.getState().boards['7'].board?.Objectives.map((o) => o.TacticalObjectiveId)).toEqual(['obj-1']);
    expect(useCommandStore.getState().pendingLocalRows).toEqual({});
  });

  it('closes the call only after the command close settles (dependsOn), and not after a refused command close', async () => {
    useCommandStore.setState({ boards: { '7': { callId: '7', board: board(7), adHocUnits: [], adHocPersonnel: [], isProvisional: false, lastRefreshed: 1 } }, activeCallId: '7' });
    runtime.connectivity.setOnline(false);
    const result = await useCommandStore.getState().endCommand('7', { closeCall: { type: 1, notes: 'Done', sendNotification: true } });
    expect(useCommandStore.getState().boards['7']).toBeUndefined();
    expect(useCommandStore.getState().activeCallId).toBeNull();
    const rows = await runtime.rows();
    expect(rows.map((row) => row.type)).toEqual([IC_EVENT.closeCommand, IC_EVENT.closeCall]);
    expect(rows[1].dependsOn).toBe(JSON.stringify([result.command?.id]));

    jest.mocked(closeCommand).mockResolvedValue(ok({}) as never);
    jest.mocked(closeCallWith).mockResolvedValue({ Status: 'success' } as never);
    runtime.connectivity.setOnline(true);
    await runtime.outbox.drain();
    expect(jest.mocked(closeCommand).mock.invocationCallOrder[0]).toBeLessThan(jest.mocked(closeCallWith).mock.invocationCallOrder[0]);
    expect(closeCallWith).toHaveBeenCalledWith(expect.anything(), { callId: '7', type: 1, note: 'Done', sendNotification: true });

    useCommandStore.setState({ boards: { '8': { callId: '8', board: board(8), adHocUnits: [], adHocPersonnel: [], isProvisional: false, lastRefreshed: 1 } }, activeCallId: '8' });
    jest.mocked(closeCommand).mockRejectedValueOnce(httpError(403));
    const refused = await useCommandStore.getState().endCommand('8', { closeCall: { type: 1 } });
    expect(refused.command?.outcome).toBe('rejected');
    expect(refused.call).toBeNull();
    // The command is still active on the server: the board stays.
    expect(useCommandStore.getState().boards['8'].board?.Command.IncidentCommandId).toBe('ic-8');
    expect(useCommandStore.getState().activeCallId).toBe('8');
  });

  it('moves a resource to a lane through MoveResource and back to the pool through AssignResource', async () => {
    const row = assignmentRow;
    const withRow = board(7, { Assignments: [row] });
    jest.mocked(getCommandBoard).mockResolvedValue(envelope(withRow));
    jest.mocked(moveResource).mockResolvedValue(envelope(row));
    jest.mocked(assignResource).mockResolvedValue(envelope(row));
    useCommandStore.setState({ boards: { '7': { callId: '7', board: withRow, adHocUnits: [], adHocPersonnel: [], isProvisional: false, lastRefreshed: 1 } } });

    const toLane = await useCommandStore.getState().dispatchCommandEvent(IC_EVENT.moveResource, { callId: '7', body: { ResourceAssignmentId: 'a1', TargetNodeId: 'n2' } });
    expect(toLane.outcome).toBe('sent');
    expect(moveResource).toHaveBeenCalledWith(expect.anything(), { ResourceAssignmentId: 'a1', TargetNodeId: 'n2' });

    // Core's MoveResource refuses a blank target (400): the pool move re-saves the row with no lane.
    const toPool = await useCommandStore.getState().dispatchCommandEvent(IC_EVENT.moveResource, { callId: '7', body: { ResourceAssignmentId: 'a1', TargetNodeId: '' } });
    expect(toPool.outcome).toBe('sent');
    expect(moveResource).toHaveBeenCalledTimes(1);
    expect(assignResource).toHaveBeenCalledWith(expect.anything(), { ...row, CommandStructureNodeId: '' });

    // A row on neither the board nor the server (released meanwhile) has nothing to move.
    jest.mocked(getCommandBoard).mockResolvedValue(envelope(board(7)));
    const gone = await useCommandStore.getState().dispatchCommandEvent(IC_EVENT.moveResource, { callId: '7', body: { ResourceAssignmentId: 'a9', TargetNodeId: '' } });
    expect(gone.outcome).toBe('sent');
    expect(assignResource).toHaveBeenCalledTimes(1);
  });

  it('sends writes queued against rows created offline with the ids the server gave those rows', async () => {
    const lane: CommandStructureNode = { CommandStructureNodeId: 'n1', IncidentCommandId: 'ic-7', DepartmentId: 1, CallId: 7, Name: 'Interior', NodeType: 0, SortOrder: 0 };
    const row = assignmentRow;

    useCommandStore.setState({ boards: { '7': { callId: '7', board: board(7), adHocUnits: [], adHocPersonnel: [], isProvisional: false, lastRefreshed: 1 } } });
    runtime.connectivity.setOnline(false);

    // Offline: add a lane, assign a resource into it, nest a lane under it, then move the resource back to the pool.
    const addLane = await useCommandStore.getState().dispatchCommandEvent(IC_EVENT.saveNode, {
      callId: '7',
      resolveCommandId: true,
      local: { collection: 'Nodes', idField: 'CommandStructureNodeId' },
      body: { CallId: 7, Name: 'Interior', NodeType: 0, ParentNodeId: null, SortOrder: 0 },
    });

    const assign = await useCommandStore.getState().dispatchCommandEvent(IC_EVENT.assignResource, {
      callId: '7',
      resolveCommandId: true,
      local: { collection: 'Assignments', idField: 'ResourceAssignmentId' },
      body: { CallId: 7, CommandStructureNodeId: `local-${addLane.id}`, ResourceKind: 1, ResourceId: 'u1' },
    });

    await useCommandStore.getState().dispatchCommandEvent(IC_EVENT.saveNode, { callId: '7', resolveCommandId: true, body: { CallId: 7, Name: 'Floor 2', NodeType: 0, ParentNodeId: `local-${addLane.id}`, SortOrder: 1 } });
    await useCommandStore.getState().dispatchCommandEvent(IC_EVENT.moveResource, { callId: '7', body: { ResourceAssignmentId: `local-${assign.id}`, TargetNodeId: '' } });

    jest
      .mocked(saveNode)
      .mockResolvedValueOnce(envelope(lane))
      .mockResolvedValueOnce(envelope({ ...lane, CommandStructureNodeId: 'n2', ParentNodeId: 'n1' }));
    jest.mocked(assignResource).mockResolvedValue(envelope(row));
    jest.mocked(getCommandBoard).mockResolvedValue(envelope(board(7, { Nodes: [lane], Assignments: [row] })));
    runtime.connectivity.setOnline(true);
    await runtime.outbox.drain();
    await flush();

    expect(assignResource).toHaveBeenNthCalledWith(1, expect.anything(), expect.objectContaining({ CommandStructureNodeId: 'n1', ResourceId: 'u1', IncidentCommandId: 'ic-7' }));
    expect(saveNode).toHaveBeenNthCalledWith(2, expect.anything(), expect.objectContaining({ Name: 'Floor 2', ParentNodeId: 'n1' }));
    // The pool move re-saves the server's row, not a row the server never had.
    expect(assignResource).toHaveBeenNthCalledWith(2, expect.anything(), { ...row, CommandStructureNodeId: '' });
    expect(useCommandStore.getState().resolvedLocalIds).toEqual({
      [`local-${addLane.id}`]: expect.objectContaining({ callId: '7', serverId: 'n1' }),
      [`local-${assign.id}`]: expect.objectContaining({ callId: '7', serverId: 'a1' }),
    });
    expect(useCommandStore.getState().pendingLocalRows).toEqual({});
    expect(await runtime.rows()).toEqual([]);
  });

  it('holds back a write whose row is still waiting for its create, and sends an unknown local id as it is', async () => {
    useCommandStore.setState({ boards: { '7': { callId: '7', board: board(7), adHocUnits: [], adHocPersonnel: [], isProvisional: false, lastRefreshed: 1 } } });
    useCommandStore.getState().addLocalRow({ eventId: 'e1', callId: '7', collection: 'Assignments', row: { ResourceAssignmentId: 'local-e1', __localEventId: 'e1' } });

    const held = await useCommandStore.getState().dispatchCommandEvent(IC_EVENT.moveResource, { callId: '7', body: { ResourceAssignmentId: 'local-e1', TargetNodeId: 'n2' } });
    expect(held.outcome).toBe('queued');
    expect(moveResource).not.toHaveBeenCalled();
    await runtime.outbox.discard(held.id, { confirmed: true });

    // Its create was refused or discarded: nothing on the server has the id, and the server answers for it.
    jest.mocked(moveResource).mockResolvedValue(envelope(assignmentRow));
    const orphan = await useCommandStore.getState().dispatchCommandEvent(IC_EVENT.moveResource, { callId: '7', body: { ResourceAssignmentId: 'local-e9', TargetNodeId: 'n2' } });
    expect(orphan.outcome).toBe('sent');
    expect(moveResource).toHaveBeenCalledWith(expect.anything(), { ResourceAssignmentId: 'local-e9', TargetNodeId: 'n2' });
  });

  it('keeps the server ids of acknowledged creates for the retention period only', () => {
    useCommandStore.getState().resolveLocalId('e1', '7', 'a1', scopeA);
    runtime.clock.advance(RESOLVED_LOCAL_ID_RETENTION_MS + 1);
    useCommandStore.getState().resolveLocalId('e2', '7', 'a2', scopeA);
    expect(Object.keys(useCommandStore.getState().resolvedLocalIds)).toEqual(['local-e2']);
  });

  describe('placeholder ids across a sign-out or department switch', () => {
    const lane: CommandStructureNode = { CommandStructureNodeId: 'n1', IncidentCommandId: 'ic-7', DepartmentId: 1, CallId: 7, Name: 'Interior', NodeType: 0, SortOrder: 0 };
    const otherMember: DataSessionScope = { server: 'https://api.resgrid.com', departmentId: 1, userId: 'user-b' };

    /** What a sign-out and the next member's sign-in do to the data layer: another session, and every store reset. */
    const switchSession = async (next: DataSessionScope): Promise<void> => {
      runtime.setScope(next);

      for (const reset of defaultResetRegistry.getStoreResets().values()) await reset('logout');
    };

    /** Offline: a lane added, then a resource assigned into it (a write naming the lane's placeholder id). */
    const queueLaneAndAssignment = async (): Promise<{ laneId: string }> => {
      useCommandStore.setState({ boards: { '7': { callId: '7', board: board(7), adHocUnits: [], adHocPersonnel: [], isProvisional: false, lastRefreshed: 1 } } });
      runtime.connectivity.setOnline(false);

      const addLane = await useCommandStore.getState().dispatchCommandEvent(IC_EVENT.saveNode, {
        callId: '7',
        resolveCommandId: true,
        local: { collection: 'Nodes', idField: 'CommandStructureNodeId' },
        body: { CallId: 7, Name: 'Interior', NodeType: 0, ParentNodeId: null, SortOrder: 0 },
      });

      await useCommandStore
        .getState()
        .dispatchCommandEvent(IC_EVENT.assignResource, { callId: '7', resolveCommandId: true, body: { CallId: 7, CommandStructureNodeId: `local-${addLane.id}`, ResourceKind: 1, ResourceId: 'u1' } });
      jest.mocked(assignResource).mockResolvedValue(envelope(assignmentRow));
      jest.mocked(getCommandBoard).mockResolvedValue(envelope(board(7, { Nodes: [lane] })));
      runtime.connectivity.setOnline(true);

      return { laneId: addLane.id };
    };

    it('still sends a write held for its member with the id the server gave its row before the sign-out', async () => {
      jest.mocked(saveNode).mockResolvedValue(envelope(lane));
      const { laneId } = await queueLaneAndAssignment();

      // Only the lane gets out before the member signs out; the assignment is held for them.
      await runtime.outbox.drain({ filter: (event) => event.id === laneId });
      await switchSession(otherMember);
      await expect(runtime.outbox.drain()).resolves.toMatchObject({ held: 1, sent: [] });
      expect(useCommandStore.getState()).toMatchObject({ boards: {}, pendingLocalRows: {} });

      await switchSession(scopeA);
      await runtime.outbox.drain();

      expect(assignResource).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ CommandStructureNodeId: 'n1', ResourceId: 'u1' }));
      expect(await runtime.rows()).toEqual([]);
    });

    it("records the id when the create's answer lands after the session changed, without touching the next member's board", async () => {
      const { laneId } = await queueLaneAndAssignment();

      jest.mocked(saveNode).mockImplementation(async () => {
        await switchSession(otherMember);

        return envelope(lane);
      });
      await runtime.outbox.drain();
      await flush();

      // Held for its member, and no read of the earlier session's board.
      expect(assignResource).not.toHaveBeenCalled();
      expect(getCommandBoard).not.toHaveBeenCalled();
      expect(useCommandStore.getState()).toMatchObject({ boards: {}, pendingLocalRows: {}, resolvedLocalIds: { [`local-${laneId}`]: expect.objectContaining({ serverId: 'n1' }) } });

      await switchSession(scopeA);
      await runtime.outbox.drain();

      expect(assignResource).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ CommandStructureNodeId: 'n1' }));
    });

    it('resolves a placeholder only for the session that queued its create; Clear all local data drops them', async () => {
      useCommandStore.getState().resolveLocalId('e1', '7', 'n1', scopeA);
      // An entry an older build persisted, before entries named their session.
      useCommandStore.setState((state) => ({ resolvedLocalIds: { ...state.resolvedLocalIds, 'local-e0': { callId: '7', serverId: 'n0', resolvedAt: runtime.clock.now() } } }));

      expect(resolvedServerId(useCommandStore.getState(), 'local-e1', { ...scopeA, unitId: 99 })).toBe('n1');
      expect(resolvedServerId(useCommandStore.getState(), 'local-e1', otherMember)).toBeNull();
      expect(resolvedServerId(useCommandStore.getState(), 'local-e1', { ...scopeA, departmentId: 2 })).toBeNull();
      expect(resolvedServerId(useCommandStore.getState(), 'local-e0', otherMember)).toBe('n0');

      await defaultResetRegistry.getStoreResets().get('data.incident-command')?.('department-switch');
      expect(Object.keys(useCommandStore.getState().resolvedLocalIds)).toEqual(['local-e1', 'local-e0']);

      await defaultResetRegistry.getStoreResets().get('data.incident-command')?.('clear-all-data');
      expect(useCommandStore.getState().resolvedLocalIds).toEqual({});
    });
  });

  it('syncs every board from /Sync/Bundle and persists in the frozen command-storage shape', async () => {
    jest.mocked(getSyncBundle).mockResolvedValue(ok({ ServerTimestampMs: 77, Boards: [board(7)], AdHocUnits: [{ CallId: 7, ReleasedOn: null }], AdHocPersonnel: [] }) as never);
    await useCommandStore.getState().syncFromServer();
    expect(useCommandStore.getState().boards['7'].adHocUnits).toHaveLength(1);
    expect(useCommandStore.getState().lastSyncTimestampMs).toBe(77);
    expect(Object.keys(persisted(runtime.kv, 'command-storage')?.state ?? {})).toEqual(['boards', 'activeCallId', 'lastSyncTimestampMs', 'pendingLocalRows', 'resolvedLocalIds']);
  });

  it('rehydrates legacy IC boards (no Needs) and repairs a dangling activeCallId', async () => {
    const legacy = { ...board(9) } as Record<string, unknown>;
    delete legacy.Needs;
    runtime.kv.set(
      'command-storage',
      JSON.stringify({ state: { boards: { '9': { callId: '9', board: legacy, adHocUnits: [], adHocPersonnel: [], isProvisional: false, lastRefreshed: 1 } }, activeCallId: 'gone', lastSyncTimestampMs: 5 }, version: 0 })
    );
    await setDataStorage(runtime.kv);
    expect(useCommandStore.getState().boards['9'].board?.Needs).toEqual([]);
    expect(useCommandStore.getState().activeCallId).toBe('9');
  });

  it('keeps the boards legacy IC stored at version 4 (web and Electron) and those Omni stored before it had a version', async () => {
    const entry = { callId: '9', board: board(9), adHocUnits: [], adHocPersonnel: [], isProvisional: false, lastRefreshed: 1 };
    const resolvedLocalIds = { 'local-e1': { callId: '9', serverId: 's1', resolvedAt: Date.now() } };
    const pendingLocalRows = { e2: { eventId: 'e2', callId: '9', collection: 'Needs', row: { IncidentNeedId: 'local-e2' } } };

    runtime.kv.set('command-storage', JSON.stringify({ state: { boards: { '9': entry }, activeCallId: '9', lastSyncTimestampMs: 5 }, version: 4 }));
    await setDataStorage(runtime.kv);
    expect(useCommandStore.getState()).toMatchObject({ activeCallId: '9', lastSyncTimestampMs: 5 });
    expect(Object.keys(useCommandStore.getState().boards)).toEqual(['9']);

    runtime.kv.set('command-storage', JSON.stringify({ state: { boards: { '9': entry }, activeCallId: '9', lastSyncTimestampMs: 6, pendingLocalRows, resolvedLocalIds }, version: 0 }));
    await setDataStorage(runtime.kv);
    expect(useCommandStore.getState()).toMatchObject({ lastSyncTimestampMs: 6, pendingLocalRows, resolvedLocalIds });
    expect(persisted(runtime.kv, 'command-storage')?.version).toBe(4);
  });

  it('drops the device-local boards of the first IC builds and fills in what later versions added', async () => {
    runtime.kv.set('command-storage', JSON.stringify({ state: { boards: { '1': { assignments: [], resources: [] }, '2': { callId: '2', board: null, adHocUnits: [] } }, activeCallId: '1' }, version: 1 }));
    await setDataStorage(runtime.kv);
    expect(useCommandStore.getState()).toMatchObject({ activeCallId: '2', lastSyncTimestampMs: 0, pendingLocalRows: {}, resolvedLocalIds: {} });
    expect(useCommandStore.getState().boards).toEqual({ '2': { callId: '2', board: null, adHocUnits: [], adHocPersonnel: [] } });
  });

  it('withPendingLocalRows only carries rows of the same call', () => {
    const merged = withPendingLocalRows('7', board(7), { e1: { eventId: 'e1', callId: '7', collection: 'Needs', row: { IncidentNeedId: 'local-e1' } }, e2: { eventId: 'e2', callId: '8', collection: 'Needs', row: {} } });
    expect(merged?.Needs).toHaveLength(1);
  });
});

describe('resource incident view (Unit view tier)', () => {
  it('treats not_found as "no command" and refetches only loaded views on ping', async () => {
    jest.mocked(getResourceIncidentView).mockResolvedValue(notFound(null) as never);
    await useResourceViewStore.getState().fetchIncidentView('7', 10);
    expect(getResourceIncidentView).toHaveBeenCalledWith(expect.anything(), { callId: '7', unitId: 10 });
    expect(useResourceViewStore.getState().viewsByCall['7']).toBeNull();
    expect(useResourceViewStore.getState().errors.view).toBeNull();
    await useResourceViewStore.getState().handleIncidentCommandUpdated('8');
    expect(getResourceIncidentView).toHaveBeenCalledTimes(1);
  });
});
