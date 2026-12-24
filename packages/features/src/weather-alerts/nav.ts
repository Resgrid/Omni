import type { Capabilities } from '@resgrid/config';
import type { NavBadge } from '@resgrid/data';
import type { LucideIcon } from 'lucide-react-native';
import { CloudLightning, Settings2 } from 'lucide-react-native';

/**
 * This feature's nav entries, shaped like the app shell's `NavEntry` minus `placement` (the variant's nav.ts decides
 * tab / sidebar / hidden and spreads these in), so features never import the shell (omni-plan §5.4).
 */
export interface FeatureNavEntry {
  id: string;
  /** Static route path inside the variant's `(app)` group. */
  href: string;
  labelKey: string;
  /** Shorter label for a bottom tab. */
  tabLabelKey?: string;
  defaultLabel?: string;
  /** Department terminology key (`TermKeys.*`). */
  termKey?: string;
  icon?: LucideIcon;
  /** Department feature flag(s); unknown flags are disabled. */
  requiresFlag?: string | readonly string[];
  requiresCapability?: (capabilities: Capabilities) => boolean;
  /** Count badge beside the entry (the shell's `NavEntry.badge`). */
  badge?: NavBadge;
}

export const weatherAlertsNav: readonly FeatureNavEntry[] = [
  // The badge counts the department's active Extreme and Severe alerts.
  { id: 'weather-alerts', href: '/weather-alerts', labelKey: 'weather_alerts.title', tabLabelKey: 'tabs.weather_alerts', defaultLabel: 'Weather Alerts', icon: CloudLightning, badge: 'weather' },
  {
    id: 'weather-alerts-settings',
    href: '/weather-alerts/settings',
    labelKey: 'weather_alerts.settings_title',
    defaultLabel: 'Weather Alert Settings',
    icon: Settings2,
    requiresCapability: (capabilities) => capabilities.weatherAlerts.admin,
  },
];
