import { FeatureFlagKeys, type FeatureFlagStatus, useFeatureFlagStatus } from '@resgrid/auth';
import { useHasModule } from '@resgrid/config';
import { useVacanciesStore, type VacanciesAvailability } from '@resgrid/data';
import { useEffect } from 'react';

export type VacanciesVisibility = 'loading' | 'visible' | 'hidden';

export interface VacanciesVisibilityInput {
  /** The variant ships Shifts (callbacks live under it). */
  hasModule: boolean;
  /** The department's Shifts.Vacancies flag (unknown until the flags load; an unlisted flag is off). */
  flag: FeatureFlagStatus;
  /** What GetMyOffers said: unknown until it answers, unavailable after a 404. */
  availability: VacanciesAvailability;
}

/**
 * Whether this app shows callbacks now: the variant ships Shifts, Shifts.Vacancies is on and GetMyOffers did not answer 404. Waits while
 * the flag or the first answer is unknown.
 */
export const vacanciesVisibility = ({ hasModule, flag, availability }: VacanciesVisibilityInput): VacanciesVisibility => {
  if (!hasModule || flag === 'disabled' || availability === 'unavailable') return 'hidden';

  if (flag === 'unknown') return 'loading';

  return availability === 'available' ? 'visible' : 'loading';
};

/** `vacanciesVisibility` for this session; reads My offers (every member's own list, the availability probe) while the answer is unknown. */
export function useVacanciesVisibility(): VacanciesVisibility {
  const hasModule = useHasModule('shifts');
  const flag = useFeatureFlagStatus(FeatureFlagKeys.ShiftsVacancies);
  const availability = useVacanciesStore((state) => state.availability);

  useEffect(() => {
    if (hasModule && flag === 'enabled' && availability === 'unknown') void useVacanciesStore.getState().fetchMyOffers();
  }, [hasModule, flag, availability]);

  return vacanciesVisibility({ hasModule, flag, availability });
}
