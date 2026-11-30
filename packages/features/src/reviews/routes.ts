/** Workforce Pro supervisor review (Responder `/reviews`): My reviews. A checklist run's review sits on the run sheet itself. */
export const REVIEW_ROUTE_PATTERNS = {
  list: '/reviews',
} as const;

export const reviewRoutes = {
  list: (): string => '/reviews',
} as const;
