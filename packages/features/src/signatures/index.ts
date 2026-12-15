// @resgrid/features/signatures — e-Sign in the apps (Core Signatures v4): Signatures to sign (the member's steps whose turn it is),
// one request to sign or decline with a reason, and the signature point sheet any feature opens with `{ kind, subjectId }`. Level 2
// signatures go through the in-app step-up sheet. "Signed on paper" (PaperSignatureSheet) records the member's attestation that a named
// person signed a paper copy (typed signer names are retired). Online only. Route files:
//   export { PendingSignaturesScreen as default } from '@resgrid/features/signatures';
//   export { SignatureStepScreen as default } from '@resgrid/features/signatures';
// Re-exported through one statement.
import { PaperSignatureSheet, type PaperSignatureSheetProps } from './components/paper-signature-sheet';
import { SealedCopyNote, type SealedCopyNoteProps } from './components/sealed-copy-note';
import { SignaturePointSheet, type SignaturePointSheetProps } from './components/signature-point-sheet';
import { needsStepUp, parseSignatureRequestId, signatureBlockedKey, signatureLevelKey, signatureOutcomeKey, signatureRequestStatusKey, signerStatusKey } from './lib/signature-format';
import { signaturesNav } from './nav';
import { SIGNATURE_ROUTE_PATTERNS, signatureRoutes } from './routes';
import { default as PendingSignaturesScreen } from './screens/pending-signatures';
import { default as SignatureStepScreen, type SignatureStepScreenProps } from './screens/signature-step';

export {
  needsStepUp,
  PaperSignatureSheet,
  type PaperSignatureSheetProps,
  parseSignatureRequestId,
  PendingSignaturesScreen,
  SealedCopyNote,
  type SealedCopyNoteProps,
  SIGNATURE_ROUTE_PATTERNS,
  signatureBlockedKey,
  signatureLevelKey,
  signatureOutcomeKey,
  SignaturePointSheet,
  type SignaturePointSheetProps,
  signatureRequestStatusKey,
  signatureRoutes,
  signaturesNav,
  SignatureStepScreen,
  type SignatureStepScreenProps,
  signerStatusKey,
};
