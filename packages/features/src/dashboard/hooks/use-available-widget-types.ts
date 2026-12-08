import { featureFlagsStore } from '@resgrid/auth';
import { useMemo } from 'react';

import { isWidgetTypeAvailable, WIDGET_REQUIRED_FLAGS, WIDGET_TYPES, type WidgetType } from '../lib/widget-types';

const FLAG_KEYS = Array.from(new Set(Object.values(WIDGET_REQUIRED_FLAGS).filter((key): key is string => !!key))).sort();

/**
 * The widget types this department's board shows and offers, in add-menu order: a type behind a department flag (the Shifts SM2 shift
 * roster behind Shifts.Workspace) only while the flag is on. Re-renders only when one of those flags changes.
 */
export function useAvailableWidgetTypes(): readonly WidgetType[] {
  // One character per gating flag, so the selector returns a primitive (no new array each store change).
  const signature = featureFlagsStore((state) => FLAG_KEYS.map((key) => (state.flags[key]?.enabled === true ? '1' : '0')).join(''));

  return useMemo(() => {
    const enabled = new Set(FLAG_KEYS.filter((_key, index) => signature[index] === '1'));

    return WIDGET_TYPES.filter((type) => isWidgetTypeAvailable(type, (key) => enabled.has(key)));
  }, [signature]);
}
