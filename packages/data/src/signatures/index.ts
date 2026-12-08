// e-Sign in the apps (Core Signatures v4): pending steps, a step's view, signing or declining it, signature points and a subject's
// signatures. Online only. Re-exported through one statement.
import {
  canRecordPaperSignature,
  hasValidPaperAttestation,
  PAPER_SIGNER_NAME_MAX_LENGTH,
  type SignatureActionOutcome,
  type SignatureOutcomeCode,
  signatureOutcomeOfError,
  signatureRefusalCode,
  SIGNATURES_STEP_UP,
  type SignaturesAvailability,
  type SignaturesState,
  SignatureStepUpCancelledError,
  signatureStepUpRequirementOf,
  signatureSubjectKey,
  useSignaturesStore,
  withSignatureStepUp,
} from './signatures-store';

export {
  canRecordPaperSignature,
  hasValidPaperAttestation,
  PAPER_SIGNER_NAME_MAX_LENGTH,
  type SignatureActionOutcome,
  type SignatureOutcomeCode,
  signatureOutcomeOfError,
  signatureRefusalCode,
  SIGNATURES_STEP_UP,
  type SignaturesAvailability,
  type SignaturesState,
  SignatureStepUpCancelledError,
  signatureStepUpRequirementOf,
  signatureSubjectKey,
  useSignaturesStore,
  withSignatureStepUp,
};
