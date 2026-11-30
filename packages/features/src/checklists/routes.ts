import { routePathWithQuery } from '@resgrid/core/navigation/route-paths';

/**
 * Checklists route (Responder and Unit). One screen: due checks, on-demand forms, history and the run sheet over it;
 * `?occurrenceId=` opens a scheduled check directly (calendar entries, reminders); `?definitionId=` starts an on-demand
 * checklist (a scanned checklist label); `?runId=` opens a run by its completion id. Ids pass `isSafeRouteId`; a refused
 * one builds no path (null, reported).
 */
export const CHECKLISTS_ROUTE_PATTERNS = {
  list: '/checklists',
} as const;

export const checklistsRoutes = {
  checklistsList: (occurrenceId?: string): string | null => routePathWithQuery('checklists.list', '/checklists', { occurrenceId }),
  /** Starts an on-demand checklist (a scanned checklist label): `?definitionId=`. */
  startChecklist: (definitionId: string): string | null => routePathWithQuery('checklists.start', '/checklists', { definitionId }),
  /** Opens one run by its completion id over the checklists screen (a review in My reviews, a correction run): `?runId=`. */
  openRun: (completionId: string): string | null => routePathWithQuery('checklists.run', '/checklists', { runId: completionId }),
} as const;

export const { checklistsList } = checklistsRoutes;
