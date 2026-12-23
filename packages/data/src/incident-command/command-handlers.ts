import {
  acknowledgeIncidentTimer,
  addIncidentNote,
  type ApiContext,
  assignIncidentRole,
  assignResource,
  type CloseCallRequest,
  closeCallWith,
  closeCommand,
  completeObjective,
  createAdHocPersonnel,
  createAdHocUnit,
  deleteAnnotation,
  deleteNode,
  establishCommand,
  getCommandBoard,
  isV4NotFound,
  moveResource,
  releaseAdHocPersonnel,
  releaseAdHocUnit,
  releaseResource,
  removeIncidentRole,
  saveAnnotation,
  saveIncidentNeed,
  saveNode,
  saveObjective,
  setNeedStatus,
  startIncidentTimer,
  updateCommandDetails,
  updateObjectiveProgress,
  V4FailureError,
} from '@resgrid/api';
import type {
  AddIncidentNoteInput,
  CommandStructureNode,
  CompleteObjectiveInput,
  EstablishCommandInput,
  IncidentAdHocPersonnel,
  IncidentAdHocUnit,
  IncidentCommand,
  IncidentCommandResult,
  IncidentMapAnnotation,
  IncidentNeed,
  IncidentRoleAssignment,
  IncidentTimer,
  MoveResourceInput,
  ResourceAssignment,
  ResourceAssignmentResult,
  SetNeedStatusInput,
  TacticalObjective,
  UpdateCommandDetailsInput,
  UpdateObjectiveProgressInput,
} from '@resgrid/models';
import type { OfflineScope, OutboxEvent, OutboxHandler } from '@resgrid/offline';

import { assertV4Success, unwrapItem } from '../core/envelope';
import { defineDataHandler } from '../core/outbox';
import { getDataApiContext, getDataLogger } from '../core/runtime';
import { IC_EVENT, type IcEventPayload, type IcEventType, LOCAL_ID_PREFIX, resolvedServerId, useCommandStore } from './command-store';

class NoIncidentCommandError extends Error {
  constructor() {
    super('No active incident command for the call yet.');
    this.name = 'NoIncidentCommandError';
  }
}

class PendingCreateError extends Error {
  constructor() {
    super('The board item this write refers to has not reached the server yet.');
    this.name = 'PendingCreateError';
  }
}

/** The server id for each board row id a write names. */
interface ToServerId {
  (id: string): string;
  (id: string | null | undefined): string | null | undefined;
}

/**
 * Server ids for the board row ids a write of this session names. A row created offline carries `local-<eventId>` until
 * its create is acknowledged, and writes queued against it meanwhile (moving a resource assigned offline, filling,
 * editing or nesting under a lane added offline) still name that id. Writes for one incident replay in order, so by the
 * time such a write is sent its create has been acknowledged and has recorded the server's id, under the session that
 * queued both, which keeps it through a sign-out while the write is held for that member. A create still queued holds
 * the write back (retried); one that was refused or discarded left nothing on the server, and the id goes as it is for
 * the server to answer.
 */
const serverIdsFor = (scope: OfflineScope): ToServerId => {
  function toServerId(id: string): string;
  function toServerId(id: string | null | undefined): string | null | undefined;
  function toServerId(id: string | null | undefined): string | null | undefined {
    if (!id?.startsWith(LOCAL_ID_PREFIX)) return id;

    const state = useCommandStore.getState();
    const resolved = resolvedServerId(state, id, scope);

    if (resolved) return resolved;

    if (state.pendingLocalRows[id.slice(LOCAL_ID_PREFIX.length)]) throw new PendingCreateError();

    return id;
  }

  return toServerId;
};

/** How Core answers a board create: the saved row, its id field holding the id the server gave it. */
interface CreateAck {
  Data?: Partial<Record<string, string | null>> | null;
}

/** How Core answers an establish: the command it created, or the one already active for the call. */
interface EstablishAck {
  Data?: IncidentCommand | null;
}

const createdId = (ack: CreateAck | null, idField: string): string | null => ack?.Data?.[idField] || null;

/** The server IncidentCommandId for a call (writes queued before the command existed). Retried until the establish lands. */
const resolveIncidentCommandId = async (ctx: ApiContext, callId: string): Promise<string> => {
  const known = useCommandStore.getState().boards[callId]?.board?.Command?.IncidentCommandId;

  if (known && !known.startsWith('local-')) return known;
  const board = unwrapItem(await getCommandBoard(ctx, { callId }));
  const id = board?.Command?.IncidentCommandId;

  if (!id) throw new NoIncidentCommandError();

  return id;
};

/** A path/query id, as the server knows it. */
const param = (payload: IcEventPayload, name: string, toServerId: ToServerId): string => toServerId(payload.params?.[name] ?? '');

const nodeWithServerIds = (node: CommandStructureNode, toServerId: ToServerId): CommandStructureNode => ({
  ...node,
  CommandStructureNodeId: toServerId(node.CommandStructureNodeId),
  ParentNodeId: toServerId(node.ParentNodeId),
});

/** The board's row for an assignment, else the server's (the board may not have refreshed since the write was queued). */
const findAssignment = async (ctx: ApiContext, callId: string, resourceAssignmentId: string): Promise<ResourceAssignment | null> => {
  const known = useCommandStore.getState().boards[callId]?.board?.Assignments?.find((row) => row.ResourceAssignmentId === resourceAssignmentId);

  if (known) return known;

  const board = unwrapItem(await getCommandBoard(ctx, { callId }));

  return board?.Assignments?.find((row) => row.ResourceAssignmentId === resourceAssignmentId) ?? null;
};

/**
 * Core's MoveResource only targets a lane (a blank TargetNodeId is a 400), so a move back to the unassigned pool
 * re-saves the assignment through AssignResource, which upserts by id and keeps a blank node as the pool. An
 * assignment no longer on the board has nothing to move — delivered, like MoveResource's own not_found.
 */
const sendMoveResource = async (ctx: ApiContext, callId: string, queued: MoveResourceInput, toServerId: ToServerId): Promise<ResourceAssignmentResult | null> => {
  const input: MoveResourceInput = { ResourceAssignmentId: toServerId(queued.ResourceAssignmentId), TargetNodeId: toServerId(queued.TargetNodeId) };

  if (input.TargetNodeId?.trim()) return moveResource(ctx, input);

  const assignment = await findAssignment(ctx, callId, input.ResourceAssignmentId);

  return assignment ? assignResource(ctx, { ...assignment, CommandStructureNodeId: '' }) : null;
};

type Sender = (ctx: ApiContext, payload: IcEventPayload, body: Record<string, unknown>, toServerId: ToServerId) => Promise<unknown>;

/** One sender per IC event type (IC `offline-event-manager` replay table, on the typed registry). */
const SENDERS: Record<IcEventType, Sender> = {
  [IC_EVENT.establishCommand]: (ctx, _payload, body) => establishCommand(ctx, body as unknown as EstablishCommandInput),
  [IC_EVENT.closeCommand]: (ctx, payload, _body, ids) => closeCommand(ctx, { incidentCommandId: param(payload, 'incidentCommandId', ids) }),
  [IC_EVENT.closeCall]: (ctx, _payload, body) => closeCallWith(ctx, body as unknown as CloseCallRequest),
  [IC_EVENT.updateCommandDetails]: (ctx, _payload, body) => updateCommandDetails(ctx, body as unknown as UpdateCommandDetailsInput),
  [IC_EVENT.assignRole]: (ctx, _payload, body) => assignIncidentRole(ctx, body as unknown as IncidentRoleAssignment),
  [IC_EVENT.removeRole]: (ctx, payload, _body, ids) => removeIncidentRole(ctx, { incidentRoleAssignmentId: param(payload, 'incidentRoleAssignmentId', ids) }),
  [IC_EVENT.createAdHocUnit]: (ctx, _payload, body) => createAdHocUnit(ctx, body as unknown as IncidentAdHocUnit),
  [IC_EVENT.releaseAdHocUnit]: (ctx, payload, _body, ids) => releaseAdHocUnit(ctx, { incidentAdHocUnitId: param(payload, 'incidentAdHocUnitId', ids) }),
  [IC_EVENT.createAdHocPersonnel]: (ctx, _payload, body) => createAdHocPersonnel(ctx, body as unknown as IncidentAdHocPersonnel),
  [IC_EVENT.releaseAdHocPersonnel]: (ctx, payload, _body, ids) => releaseAdHocPersonnel(ctx, { incidentAdHocPersonnelId: param(payload, 'incidentAdHocPersonnelId', ids) }),
  [IC_EVENT.saveNode]: (ctx, _payload, body, ids) => saveNode(ctx, nodeWithServerIds(body as unknown as CommandStructureNode, ids)),
  [IC_EVENT.updateNode]: (ctx, _payload, body, ids) => saveNode(ctx, nodeWithServerIds(body as unknown as CommandStructureNode, ids)),
  [IC_EVENT.deleteNode]: (ctx, payload, _body, ids) => deleteNode(ctx, { commandStructureNodeId: param(payload, 'commandStructureNodeId', ids) }),
  [IC_EVENT.assignResource]: (ctx, _payload, body, ids) => {
    const assignment = body as unknown as ResourceAssignment;

    return assignResource(ctx, { ...assignment, CommandStructureNodeId: ids(assignment.CommandStructureNodeId) });
  },
  [IC_EVENT.moveResource]: (ctx, payload, body, ids) => sendMoveResource(ctx, payload.callId, body as unknown as MoveResourceInput, ids),
  [IC_EVENT.releaseResource]: (ctx, payload, _body, ids) => releaseResource(ctx, { resourceAssignmentId: param(payload, 'resourceAssignmentId', ids) }),
  [IC_EVENT.saveObjective]: (ctx, _payload, body) => saveObjective(ctx, body as unknown as TacticalObjective),
  [IC_EVENT.completeObjective]: (ctx, payload, body, ids) => completeObjective(ctx, { tacticalObjectiveId: param(payload, 'tacticalObjectiveId', ids) }, body as unknown as CompleteObjectiveInput),
  [IC_EVENT.updateObjectiveProgress]: (ctx, _payload, body, ids) => {
    const input = body as unknown as UpdateObjectiveProgressInput;

    return updateObjectiveProgress(ctx, { ...input, TacticalObjectiveId: ids(input.TacticalObjectiveId) });
  },
  [IC_EVENT.saveNeed]: (ctx, _payload, body) => saveIncidentNeed(ctx, body as unknown as IncidentNeed),
  [IC_EVENT.setNeedStatus]: (ctx, _payload, body, ids) => {
    const input = body as unknown as SetNeedStatusInput;

    return setNeedStatus(ctx, { ...input, IncidentNeedId: ids(input.IncidentNeedId) });
  },
  [IC_EVENT.startTimer]: (ctx, _payload, body) => startIncidentTimer(ctx, body as unknown as IncidentTimer),
  [IC_EVENT.acknowledgeTimer]: (ctx, payload, _body, ids) => acknowledgeIncidentTimer(ctx, { incidentTimerId: param(payload, 'incidentTimerId', ids) }),
  [IC_EVENT.saveAnnotation]: (ctx, _payload, body) => saveAnnotation(ctx, body as unknown as IncidentMapAnnotation),
  [IC_EVENT.deleteAnnotation]: (ctx, payload, _body, ids) => deleteAnnotation(ctx, { incidentMapAnnotationId: param(payload, 'incidentMapAnnotationId', ids) }),
  [IC_EVENT.addNote]: (ctx, _payload, body) => addIncidentNote(ctx, body as unknown as AddIncidentNoteInput),
};

/**
 * Closes a command that was ended before this device knew its id (established offline). The establish has settled by the
 * time this is sent (writes for one incident go in order). Refused, there is nothing to close. When another member had
 * already taken command, Core answered the establish with theirs: it is not this member's to end, so the close is refused
 * and shows in Pending sync (Core refuses to close a call whose command is still active).
 */
const closeOwnCommand = async (ctx: ApiContext, callId: string, userId: string): Promise<IncidentCommandResult | null> => {
  const command = unwrapItem(await getCommandBoard(ctx, { callId }))?.Command;

  if (!command) return null;

  if (command.EstablishedByUserId?.toLowerCase() !== userId.toLowerCase()) throw new V4FailureError({ Status: 'failure' });

  return closeCommand(ctx, { incidentCommandId: command.IncidentCommandId });
};

/**
 * Creates Core saves under the id they carry (IncidentCommandService upserts by it; the ad hoc creates answer a repeated id
 * with the saved row), and the field it goes in. Sent with the outbox id, a create whose answer was lost is saved once when
 * it goes again, instead of leaving a second lane, need or unit on the board. Notes are not here: Core gives each one a new id.
 */
const CLIENT_ID_FIELDS: Partial<Record<IcEventType, string>> = {
  [IC_EVENT.assignRole]: 'IncidentRoleAssignmentId',
  [IC_EVENT.createAdHocUnit]: 'IncidentAdHocUnitId',
  [IC_EVENT.createAdHocPersonnel]: 'IncidentAdHocPersonnelId',
  [IC_EVENT.saveNode]: 'CommandStructureNodeId',
  [IC_EVENT.assignResource]: 'ResourceAssignmentId',
  [IC_EVENT.saveObjective]: 'TacticalObjectiveId',
  [IC_EVENT.saveNeed]: 'IncidentNeedId',
  [IC_EVENT.startTimer]: 'IncidentTimerId',
  [IC_EVENT.saveAnnotation]: 'IncidentMapAnnotationId',
};

/** Whether a `not_found` answer means the entry was not saved: the command was closed meanwhile, or the call is gone. */
const isCreate = (type: IcEventType): boolean => type in CLIENT_ID_FIELDS || type === IC_EVENT.establishCommand || type === IC_EVENT.addNote;

/** Types whose acknowledgement does not refresh a board (the board is gone, or it is the call). */
const NO_REFRESH = new Set<IcEventType>([IC_EVENT.closeCommand, IC_EVENT.closeCall]);

/**
 * Records the server's id for a create's optimistic row, under the session that queued it. Done in `send`, not `afterAck`:
 * the outbox skips `afterAck` when the answer lands after the session changed, and the writes that session queued against
 * the row are held for its member, who still needs the id when signing back in.
 */
const recordCreatedId = (event: OutboxEvent<IcEventPayload>, ack: CreateAck | null): void => {
  const { local, callId } = event.payload;

  if (!local) return;
  const serverId = createdId(ack, local.idField);

  if (serverId) useCommandStore.getState().resolveLocalId(event.id, callId, serverId, event.scope);
  else getDataLogger().warn({ message: 'Board create acknowledged without its id; writes queued against its row go as they are', context: { type: event.type } });
};

const createIcHandler = (type: IcEventType): OutboxHandler<IcEventPayload, unknown> =>
  defineDataHandler<IcEventPayload, unknown>({
    type,
    optimisticApply: (event) => {
      const { local, body, callId } = event.payload;

      if (!local) return;
      useCommandStore.getState().addLocalRow({ eventId: event.id, callId, collection: local.collection, row: { ...(body ?? {}), [local.idField]: `${LOCAL_ID_PREFIX}${event.id}`, __localEventId: event.id } });
    },
    send: async (event) => {
      const ctx = getDataApiContext();
      const body = { ...(event.payload.body ?? {}) };

      if (event.payload.resolveCommandId) body.IncidentCommandId = await resolveIncidentCommandId(ctx, event.payload.callId);

      const idField = CLIENT_ID_FIELDS[type];

      if (idField) body[idField] ||= event.id;

      const isUnknownClose = type === IC_EVENT.closeCommand && !event.payload.params?.incidentCommandId;
      const answer = isUnknownClose ? await closeOwnCommand(ctx, event.payload.callId, event.scope.userId) : await SENDERS[type](ctx, event.payload, body, serverIdsFor(event.scope));
      const result = assertV4Success(answer);

      // Refused, not delivered: it shows in Pending sync instead of vanishing from the board.
      if (isCreate(type) && isV4NotFound(result)) throw new V4FailureError({ Status: 'not_found' });

      // SAFETY: a board create answers the v4 envelope with the saved row in `Data`, whose id fields are strings; other writes are not read.
      recordCreatedId(event, result as CreateAck | null);

      return result;
    },
    afterAck: async (event, result) => {
      const store = useCommandStore.getState();

      store.removeLocalRow(event.id);

      if (type === IC_EVENT.establishCommand) {
        // SAFETY: an establish answers the v4 envelope with the command in `Data`.
        const established = result as EstablishAck | null;

        store.markBoardEstablished(event.payload.callId, established?.Data);
      }

      if (!NO_REFRESH.has(type) && store.boards[event.payload.callId]) await store.refreshBoard(event.payload.callId);
    },
    rollback: (event) => {
      const store = useCommandStore.getState();

      store.removeLocalRow(event.id);

      if (type === IC_EVENT.establishCommand) store.removeProvisionalBoard(event.payload.callId);
    },
  });

/** The 26 IC outbox handlers. */
export const incidentCommandHandlers: OutboxHandler<IcEventPayload, unknown>[] = (Object.values(IC_EVENT) as IcEventType[]).map(createIcHandler);
