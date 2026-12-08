import { isNumericRouteId, routePathWithId, routePathWithQuery } from '@resgrid/core/navigation/route-paths';

/** The callbacks screen's tabs (`?tab=`): my offers, and the vacancies a manager runs. */
export type VacanciesTab = 'offers' | 'vacancies';

/**
 * Shifts callbacks (Responder, under the Shifts module: `/shifts/vacancies`, `/shifts/vacancies/[id]`). A `VO:{token}` push opens the
 * list with `?token=` (the offer it names is answered by token). Vacancy ids are positive integers; one that is not builds no path.
 */
export const VACANCY_ROUTE_PATTERNS = {
  list: '/shifts/vacancies',
  detail: '/shifts/vacancies/[id]',
} as const;

/** An offer token as Core sends it: 32 hex characters (lowercase on the wire; read case-insensitively). */
export const OFFER_TOKEN = /^[0-9a-f]{32}$/i;

export const vacancyRoutes = {
  /** My offers (or the vacancies tab), with the push's offer token when one opened it. */
  list: (tab?: VacanciesTab, token?: string): string | null =>
    routePathWithQuery('vacancies.list', VACANCY_ROUTE_PATTERNS.list, { tab: tab === 'offers' ? undefined : tab, token: token && OFFER_TOKEN.test(token) ? token : undefined }),
  detail: (vacancyId: number | string): string | null => routePathWithId('vacancies.detail', vacancyId, (id) => `/shifts/vacancies/${id}`, isNumericRouteId),
} as const;

/** A route parameter as a vacancy id (first value, a positive integer), or null. */
export const readVacancyParam = (value: string | string[] | null | undefined): number | null => {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim() ?? '';

  return /^[1-9]\d{0,9}$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : null;
};

/** A route parameter as an offer token (first value, 32 hex characters), or null. */
export const readOfferTokenParam = (value: string | string[] | null | undefined): string | null => {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim() ?? '';

  return OFFER_TOKEN.test(raw) ? raw.toLowerCase() : null;
};
