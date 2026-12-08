import { PenLine } from 'lucide-react-native';

import type { FeatureNavEntry } from '../certifications/nav';
import { signatureRoutes } from './routes';

/**
 * "Signatures to sign" (Responder, e-Sign in the apps): the member's steps of signature requests whose turn it is. Shown where the
 * variant ships the `signatures` module; Core has no feature flag for it, so a server without the Signatures API answers 404 and
 * the screen says signing in the app is not available there.
 */
export const signaturesNav: readonly FeatureNavEntry[] = [
  { id: 'signatures', href: signatureRoutes.list(), labelKey: 'signatures.title', defaultLabel: 'Signatures to sign', icon: PenLine, requiresModule: 'signatures' },
];
