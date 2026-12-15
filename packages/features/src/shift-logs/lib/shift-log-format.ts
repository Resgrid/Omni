import { formatUtcInDepartmentTime, sortByUtcTime } from '@resgrid/core/utils/dates';
import { decodeUriComponentOrNull } from '@resgrid/core/utils/route-ids';
import type { DataError } from '@resgrid/data';
import { callRoutes } from '@resgrid/features/calls/routes';
import { checklistsRoutes } from '@resgrid/features/checklists/routes';
import { fireWatchRoutes } from '@resgrid/features/fire-watch/routes';
import { taskRoutes } from '@resgrid/features/tasks/routes';
import { unitsRoutes } from '@resgrid/features/units/routes';
import { workOrderRoutes } from '@resgrid/features/work-orders/routes';
import { type ShiftLogDigestLine, ShiftLogDigestSourceKey, type ShiftLogEntryView, ShiftLogState } from '@resgrid/models';

// Pure helpers for the shift log screens: labels by value, refusal codes, the window in the department's zone and where each activity
// line opens in this app. Nothing here decides what a member may do: the log's Can flags do.

const stateName = (state: number): string => {
  switch (state) {
    case ShiftLogState.HandoverSigned:
      return 'handover_signed';
    case ShiftLogState.HandoverAcknowledged:
      return 'handover_acknowledged';
    case ShiftLogState.Finalized:
      return 'finalized';
    default:
      return 'open';
  }
};

export const shiftLogStateKey = (state: number): string => `shift_logs.state.${stateName(state)}`;

export const shiftLogStateAction = (state: number): 'info' | 'warning' | 'success' | 'muted' => {
  if (state === ShiftLogState.HandoverSigned) return 'warning';

  if (state === ShiftLogState.HandoverAcknowledged) return 'success';

  return state === ShiftLogState.Finalized ? 'muted' : 'info';
};

const KNOWN_SOURCES = new Set<string>(Object.values(ShiftLogDigestSourceKey));

/** A digest source's translation key (`shift_logs.source.<key with underscores>`); an unknown source reads as "other". */
export const digestSourceKey = (source: string): string => `shift_logs.source.${KNOWN_SOURCES.has(source) ? source.replace(/-/g, '_') : 'other'}`;

const KNOWN_ERROR_CODES = new Set([
  'Conflict',
  'LogFinalized',
  'LogNotFinalized',
  'LogNotFound',
  'AlreadySigned',
  'AlreadyAcknowledged',
  'HandoverNotSigned',
  'TooManyEntries',
  'ShiftLogUnavailable',
  'WorkforceProRequired',
  'CrewRequired',
  'CrewLeadRequired',
  'NextCrewRequired',
  'SeatRequired',
  'PermissionRequired',
  'InvalidTime',
  'TextTooLong',
  'InvalidInput',
  'RecordsWriterUnavailable',
  'RecordsDefinitionUnavailable',
  'ProtectedDataRequired',
  'offline',
  'retry',
]);

/** A refusal as one of Core's stable codes (`shift_log_<Code>`), or `offline` / `retry`. */
export const shiftLogErrorCode = (error: DataError | null | undefined): string => {
  if (!error) return 'retry';

  if (error.code === 'network' || error.code === 'timeout') return 'offline';

  if (error.problemType === 'protected_data_required') return 'ProtectedDataRequired';
  const fromType = error.problemType?.startsWith('shift_log_') ? error.problemType.slice('shift_log_'.length) : null;

  if (fromType && KNOWN_ERROR_CODES.has(fromType)) return fromType;

  if (error.status === 402) return 'WorkforceProRequired';

  if (error.status === 409) return 'Conflict';

  return 'retry';
};

export const shiftLogErrorKey = (code: string): string => `shift_logs.errors.${KNOWN_ERROR_CODES.has(code) ? code : 'retry'}`;

const TIME: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' };

/** A log's entries in time order (the instants compared, not the strings); entries without a readable time go last. */
export const sortEntriesByTime = (entries: readonly ShiftLogEntryView[]): ShiftLogEntryView[] => sortByUtcTime(entries, (entry) => entry.TimeUtc);

/** An instant (UTC on the wire, sometimes without "Z") in the department's zone; '' when absent. */
export const formatLogTime = (value: string | null | undefined, zoneId: string | null, locale?: string): string => (value ? formatUtcInDepartmentTime(value, zoneId, TIME, locale) : '');

/** The log's window as "start – end" in the department's zone. */
export const formatLogWindow = (start: string, end: string, zoneId: string | null, locale?: string): string => [formatLogTime(start, zoneId, locale), formatLogTime(end, zoneId, locale)].filter(Boolean).join(' – ');

/** What this app has of each module an activity line links to (the variant's routes). */
export interface ShiftLogTargets {
  calls: boolean;
  units: boolean;
  checklists: boolean;
  tasks: boolean;
  workOrders: boolean;
  fireWatch: boolean;
}

const UNIT_IN_PATH = /[?&]unitId=([^&#]+)/i;

/** The unit of a unit-status line (the line's id is the status change; the unit is in its web path). */
const unitIdOf = (line: Pick<ShiftLogDigestLine, 'Path'>): string | null => {
  const match = line.Path ? UNIT_IN_PATH.exec(line.Path) : null;

  // A malformed escape in a server path makes the line unopenable here, never breaks the screen.
  return match?.[1] ? decodeUriComponentOrNull(match[1]) : null;
};

/**
 * Where an activity line opens in this app: the module's own screen when the app has it (calls, units, checklist occurrences, tasks,
 * work orders, fire watches and impairments), else null (training, inventory, or a module this app does not ship: open it on the web).
 */
export const digestLineRoute = (line: ShiftLogDigestLine, targets: ShiftLogTargets): string | null => {
  switch (line.Source) {
    case ShiftLogDigestSourceKey.Calls:
      return targets.calls ? callRoutes.callDetail(line.Id) : null;
    case ShiftLogDigestSourceKey.UnitsOutOfService:
      return targets.units ? unitsRoutes.detail(line.Id) : null;
    case ShiftLogDigestSourceKey.UnitStatusChanges: {
      const unitId = unitIdOf(line);

      return targets.units && unitId ? unitsRoutes.detail(unitId) : null;
    }

    case ShiftLogDigestSourceKey.ChecklistsDone:
    case ShiftLogDigestSourceKey.ChecklistsMissed:
      return targets.checklists ? checklistsRoutes.checklistsList(line.Id) : null;
    case ShiftLogDigestSourceKey.TasksDone:
    case ShiftLogDigestSourceKey.TasksOverdue:
    case ShiftLogDigestSourceKey.TasksOpen:
      return targets.tasks ? taskRoutes.detail(line.Id) : null;
    case ShiftLogDigestSourceKey.WorkOrdersOpened:
    case ShiftLogDigestSourceKey.WorkOrdersClosed:
      return targets.workOrders ? workOrderRoutes.detail(line.Id) : null;
    case ShiftLogDigestSourceKey.FireWatches:
      return targets.fireWatch ? fireWatchRoutes.watch(line.Id) : null;
    case ShiftLogDigestSourceKey.Impairments:
      return targets.fireWatch ? fireWatchRoutes.impairment(line.Id) : null;
    default:
      return null;
  }
};

/** Activity lines listed per section (the rest are counted). */
export const DIGEST_LINES_SHOWN = 5;
