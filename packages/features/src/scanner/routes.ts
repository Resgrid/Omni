import { routePathWithQuery } from '@resgrid/core/navigation/route-paths';
import { isSafeRouteId } from '@resgrid/core/utils/route-ids';

/** The label scanner (Responder and Unit, variants that link expo-camera). `?watchId=` scans checkpoints into that watch's round. */
export const SCANNER_ROUTE_PATTERNS = {
  scan: '/scan',
} as const;

export const scannerRoutes = {
  /** Null (reported) for a watch id `isSafeRouteId` refuses. */
  scan: (watchId?: string): string | null => routePathWithQuery('scanner.scan', '/scan', { watchId }),
} as const;

/** A route parameter as a safe id (first value, trimmed), or null. */
export const readScannerParam = (value: string | string[] | null | undefined): string | null => {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim() ?? '';

  if (raw === '' || raw === 'undefined' || raw === 'null') return null;

  return isSafeRouteId(raw) ? raw : null;
};
