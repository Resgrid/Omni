import { routePathWithId } from '@resgrid/core/navigation/route-paths';

/** e-Sign in the apps (Responder `/signatures`): the member's signatures to sign, and one request at `/signatures/[id]`. */
export const SIGNATURE_ROUTE_PATTERNS = {
  list: '/signatures',
  detail: '/signatures/[id]',
} as const;

/** A request id that `isSafeRouteId` refuses builds no path (null, reported). */
export const signatureRoutes = {
  list: (): string => '/signatures',
  detail: (requestId: number | string): string | null => routePathWithId('signatures.detail', requestId, (id) => `/signatures/${id}`),
} as const;
