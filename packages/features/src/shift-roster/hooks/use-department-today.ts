import { zonedToday } from '@resgrid/core/utils/dates';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useEffect, useState } from 'react';

/** How often "today" is checked again, so a screen left open across midnight moves to the new day. */
const TODAY_CHECK_MS = 60_000;

/**
 * Today in the department's zone ("yyyy-MM-dd"; SF-17): the day a roster screen asks for and highlights, never the device's date (a device
 * in another zone sees the department's day). Updates at the department's midnight while the screen is open.
 */
export function useDepartmentToday(): string {
  const zoneId = useDepartmentTimeZone();
  const [today, setToday] = useState(() => zonedToday(zoneId));

  useEffect(() => {
    setToday(zonedToday(zoneId));
    const timer = setInterval(() => setToday(zonedToday(zoneId)), TODAY_CHECK_MS);

    return () => clearInterval(timer);
  }, [zoneId]);

  return today;
}
