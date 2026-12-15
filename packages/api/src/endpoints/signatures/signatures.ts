import type {
  CaptureOfflineData,
  CaptureOfflineInput,
  PaperSignatureData,
  PendingSignatureData,
  RecordPaperSignatureInput,
  SignaturePointData,
  SignaturesApiResult,
  SignatureStepData,
  SignatureStepInput,
  SignatureStepOutcomeData,
  SigningArtifactData,
  SignPointInput,
  SubjectSignaturesData,
} from '@resgrid/models';

import { type ApiContext, defineEndpoints, request, type RequestOptions } from '../../core';

/**
 * Core v4 endpoints for e-Sign in the apps (Signatures controller: §20 signature points, S3 pending steps, S2 subject signatures and
 * offline in-person capture). Never cached: a signature binds to the content hash read just before it. Signing a point or a step at
 * level 2 needs a fresh step-up on the session: SignStep refuses with the 403 `step_up_required` problem (area `signatures`), SignPoint
 * with a 403 body `{ error: "step_up_required" }`; the app verifies in the step-up sheet and sends the same request again. A subject
 * that changed since it was read answers 409. The contract test checks every entry against Swagger.
 */
export const signaturesEndpoints = defineEndpoints('signatures', {
  getSignaturePoint: { method: 'GET', path: '/Signatures/GetSignaturePoint', query: ['kind', 'subjectId'] },
  signPoint: { method: 'POST', path: '/Signatures/SignPoint', body: 'json' },
  getMyPendingSignatures: { method: 'GET', path: '/Signatures/GetMyPendingSignatures' },
  getSignatureStep: { method: 'GET', path: '/Signatures/GetSignatureStep', query: ['requestId'] },
  signStep: { method: 'POST', path: '/Signatures/SignStep', body: 'json' },
  declineStep: { method: 'POST', path: '/Signatures/DeclineStep', body: 'json' },
  getSubjectSignatures: { method: 'GET', path: '/Signatures/GetSubjectSignatures', query: ['kind', 'subjectId'] },
  getSigningArtifact: { method: 'GET', path: '/Signatures/GetSigningArtifact', query: ['kind', 'subjectId'] },
  captureOfflineSignature: { method: 'POST', path: '/Signatures/CaptureOffline', body: 'json' },
  recordPaperSignature: { method: 'POST', path: '/Signatures/RecordPaperSignature', body: 'json' },
});

const E = signaturesEndpoints;

type SignaturesResult<T> = Promise<SignaturesApiResult<T>>;

/** A subject of a signature point or request: the Core `SignatureSubjectKinds` value and the subject's id in its module. */
export interface SignatureSubjectParams {
  kind: number;
  subjectId: string;
}

/** The signature point of one subject for this member (404 when the kind has no point or the subject is not theirs). `GET /Signatures/GetSignaturePoint`. */
export const getSignaturePoint = (ctx: ApiContext, params: SignatureSubjectParams, options?: RequestOptions): SignaturesResult<SignaturePointData> =>
  request<SignaturesApiResult<SignaturePointData>>(ctx, E.getSignaturePoint, { params }, options);

/** Signs the subject's current content at the point (403 `step_up_required` at L2 without a fresh step-up, 409 changed or already signed). `POST /Signatures/SignPoint`. */
export const signPoint = (ctx: ApiContext, body: SignPointInput, options?: RequestOptions): SignaturesResult<SignaturePointData> => request<SignaturesApiResult<SignaturePointData>>(ctx, E.signPoint, { body }, options);

/** The member's steps whose turn it is, in open requests. `GET /Signatures/GetMyPendingSignatures`. */
export const getMyPendingSignatures = (ctx: ApiContext, options?: RequestOptions): SignaturesResult<PendingSignatureData[]> =>
  request<SignaturesApiResult<PendingSignatureData[]>>(ctx, E.getMyPendingSignatures, {}, options);

/** One request as the member sees it: the statement, the content code, every step and why the member cannot sign now. `GET /Signatures/GetSignatureStep`. */
export const getSignatureStep = (ctx: ApiContext, params: { requestId: number }, options?: RequestOptions): SignaturesResult<SignatureStepData> =>
  request<SignaturesApiResult<SignatureStepData>>(ctx, E.getSignatureStep, { params }, options);

/** Signs the member's step at its level (403 `step_up_required` problem at L2, 409 RevisionChanged, 400 another refusal). `POST /Signatures/SignStep`. */
export const signStep = (ctx: ApiContext, body: SignatureStepInput, options?: RequestOptions): SignaturesResult<SignatureStepOutcomeData> =>
  request<SignaturesApiResult<SignatureStepOutcomeData>>(ctx, E.signStep, { body }, options);

/** Declines the member's step with an optional reason. `POST /Signatures/DeclineStep`. */
export const declineStep = (ctx: ApiContext, body: SignatureStepInput, options?: RequestOptions): SignaturesResult<SignatureStepOutcomeData> =>
  request<SignaturesApiResult<SignatureStepOutcomeData>>(ctx, E.declineStep, { body }, options);

/** A subject's external-signer requests (contacts masked) and signatures, with the current revision hash. `GET /Signatures/GetSubjectSignatures`. */
export const getSubjectSignatures = (ctx: ApiContext, params: SignatureSubjectParams, options?: RequestOptions): SignaturesResult<SubjectSignaturesData> =>
  request<SignaturesApiResult<SubjectSignaturesData>>(ctx, E.getSubjectSignatures, { params }, options);

/** What an in-person capture binds to: the title, the revision hash, the statement and the consent text. `GET /Signatures/GetSigningArtifact`. */
export const getSigningArtifact = (ctx: ApiContext, params: SignatureSubjectParams, options?: RequestOptions): SignaturesResult<SigningArtifactData> =>
  request<SignaturesApiResult<SigningArtifactData>>(ctx, E.getSigningArtifact, { params }, options);

/** An in-person capture made on the device, accepted only while the subject is still at the bound revision (409 otherwise). `POST /Signatures/CaptureOffline`. */
export const captureOfflineSignature = (ctx: ApiContext, body: CaptureOfflineInput, options?: RequestOptions): SignaturesResult<CaptureOfflineData> =>
  request<SignaturesApiResult<CaptureOfflineData>>(ctx, E.captureOfflineSignature, { body }, options);

/**
 * "Signed on paper": records the name of the person who signed a paper copy with the member's own L1 attestation (never that person's
 * signature). 404 when the kind takes no paper signature or the subject is not the member's to act on, 409 when the subject changed since
 * `BoundRevisionSha256`, 400 with `Data.Error` otherwise. `POST /Signatures/RecordPaperSignature`.
 */
export const recordPaperSignature = (ctx: ApiContext, body: RecordPaperSignatureInput, options?: RequestOptions): SignaturesResult<PaperSignatureData> =>
  request<SignaturesApiResult<PaperSignatureData>>(ctx, E.recordPaperSignature, { body }, options);
