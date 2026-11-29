import { ScanLine } from 'lucide-react-native';

import type { FeatureNavEntry } from '../certifications/nav';

/** "Scan a label" (Responder and Unit): opens what a Resgrid QR label is on — equipment, a location, a unit, a checklist. */
export const scannerNav: readonly FeatureNavEntry[] = [{ id: 'scan', href: '/scan', labelKey: 'scanner.title', defaultLabel: 'Scan a label', icon: ScanLine }];
