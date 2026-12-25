import { formatLocalDateString, zonedToday } from '@resgrid/core/utils/dates';
import { useDepartmentConfigStore } from '@resgrid/features/department-config';
import type { GetConfigResultData } from '@resgrid/models';

/**
 * Puts the department in a zone whose date is not this device's now, and answers with the department's date. The two zones
 * are 25 hours apart, so one of them always has another date, whatever the machine's zone and clock.
 */
export function setOtherDayDepartment(): string {
  const deviceDay = formatLocalDateString(new Date());
  const zone = zonedToday('Pacific/Kiritimati') === deviceDay ? 'Pacific/Pago_Pago' : 'Pacific/Kiritimati';

  // SAFETY: the screens read only TimeZoneId from the department config.
  useDepartmentConfigStore.setState({ config: { TimeZoneId: zone } as GetConfigResultData });

  return zonedToday(zone);
}
