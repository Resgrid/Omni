import { routePathWithId } from '@resgrid/core/navigation/route-paths';
import { isSafeRouteId } from '@resgrid/core/utils/route-ids';

/**
 * Workforce Pro Tasks (Responder `/tasks`, `/tasks/new`, `/tasks/board`, `/tasks/[id]`). Task ids are GUID strings; they pass
 * `isSafeRouteId` before they build a path, and a refused id builds none (null, reported).
 */
export const TASK_ROUTE_PATTERNS = {
  list: '/tasks',
  create: '/tasks/new',
  board: '/tasks/board',
  detail: '/tasks/[id]',
} as const;

export const taskRoutes = {
  list: (): string => '/tasks',
  /** A new task (for the member by default; others only for a seated manager). */
  create: (): string => '/tasks/new',
  /** The supervisor board (Manage tasks with a seat). */
  board: (): string => '/tasks/board',
  detail: (taskId: string): string | null => routePathWithId('tasks.detail', taskId, (id) => `/tasks/${id}`),
} as const;

/** A route parameter as a safe task id (first value, trimmed), or null. */
export const readTaskParam = (value: string | string[] | null | undefined): string | null => {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim() ?? '';

  if (raw === '' || raw === 'undefined' || raw === 'null') return null;

  return isSafeRouteId(raw) ? raw : null;
};
