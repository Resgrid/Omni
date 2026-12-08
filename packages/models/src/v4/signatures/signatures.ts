// e-Sign for apps (Core `SignaturesController` S2/S3 and §20 signature points) as the v4 Signatures controller returns it: a
// signature point (one place in a module where a member signs: the statement, the content code and the level) and signing it;
// the member's pending steps of ordered signature requests (approvals and countersignatures), one step's view, signing it at
// its level and declining it; a subject's signatures and requests (contacts masked), what an in-person capture binds to, and an
// offline in-person capture. Every signature binds to the subject's content hash (`ArtifactSha256`); a subject that changed
// since it was read is refused (409). Levels: 1 attest (the session), 2 step-up (a fresh step-up on the session), 4 external.
// Values are ints on the wire and never renumber. Dates are UTC strings.

/** The standard v4 envelope around a signatures payload. A refused step answers `Status: "failure"` with the refusal in `Data`. */
export interface SignaturesApiResult<T> {
  Data: T;
  Status?: string;
  PageSize?: number;
}

/**
 * The Core `SignatureSubjectKinds` the apps name directly (the rest arrive from the server). Ints on the wire; never renumbered.
 * TimeReport and RecordsInspection take a "signed on paper" attestation (RecordPaperSignature); TimeReportContractorSignature is the
 * contractor's (crew boss's) signature point on a time report (SubjectId: the time report id).
 */
export const SignatureSubjectKind = { TimeReport: 6, RecordsInspection: 9, TimeReportContractorSignature: 45 } as const;

/** Signature levels (Core `SignatureLevels`): 1 attest with the session, 2 step-up, 3 sealed by Resgrid, 4 external signer. */
export const SignatureLevel = { Attest: 1, StepUp: 2, Sealed: 3, External: 4 } as const;

/** How a signature stands now (Core `SignatureVerificationStates`). */
export const SignatureVerificationState = { Valid: 0, ArtifactChanged: 1, Voided: 2, SubjectMissing: 3 } as const;

/** A signature request's state (Core `SignatureRequestStatuses`). */
export const SignatureRequestStatus = { Draft: 0, Sent: 1, PartiallySigned: 2, Completed: 3, Declined: 4, Expired: 5, Voided: 6 } as const;

/** One step of a request: how far its signer got (Core `SignatureSignerStatuses`). */
export const SignatureSignerStatus = { Pending: 0, Opened: 1, Verified: 2, Signed: 3, Declined: 4 } as const;

/** A step's signer kind: 0 an outside signer (L4), 1 a member (L1/L2). */
export const SignatureSignerKind = { External: 0, Member: 1 } as const;

/** How external steps sign: 0 a remote link, 1 in person (the app may capture these offline). */
export const SignatureChannel = { Remote: 0, InPerson: 1 } as const;

/**
 * Why a step (or an offline capture) was refused (Core `SignatureRequestRefusals`, sent by name). `StepUpRequired` comes back as the
 * 403 `step_up_required` problem; `RevisionChanged` with HTTP 409.
 */
export const SignatureRefusal = {
  None: 'None',
  InvalidRequest: 'InvalidRequest',
  SubjectNotFound: 'SubjectNotFound',
  RemoteNeedsAddon: 'RemoteNeedsAddon',
  ProviderUnavailable: 'ProviderUnavailable',
  RevisionChanged: 'RevisionChanged',
  RequestClosed: 'RequestClosed',
  ProviderFailed: 'ProviderFailed',
  ContactRequired: 'ContactRequired',
  NotYourTurn: 'NotYourTurn',
  NotEligible: 'NotEligible',
  StepUpRequired: 'StepUpRequired',
  PasskeyRequired: 'PasskeyRequired',
  NotASigner: 'NotASigner',
  ArtifactMismatch: 'ArtifactMismatch',
} as const;

/** One signature on a point's current revision. */
export interface SignaturePointSignatureData {
  SignatureRecordId: number;
  SignerName: string | null;
  Level: number;
  SignedOn: string;
  /** `SignatureVerificationState`. */
  State: number;
}

/** `GET Signatures/GetSignaturePoint` / `POST Signatures/SignPoint` data: what the member signs at one point and who signed. */
export interface SignaturePointData {
  /** Core `SignatureSubjectKinds`. */
  Kind: number;
  SubjectId: string;
  UseKey: string | null;
  Title: string | null;
  /** The exact statement the signer agrees to (stored with the signature). */
  StatementText: string | null;
  RevisionId: string | null;
  /** The content hash the signature binds to; sent back with SignPoint so a changed subject is refused (409). */
  ArtifactSha256: string | null;
  /** The short content code the member can compare with the web page. */
  ContentCode: string | null;
  /** `SignatureLevel`: 2 needs a fresh step-up on the session. */
  RequiredLevel: number;
  CanSign: boolean;
  /** Why not (shown as is), when `CanSign` is false and the member already signed or may not sign now. */
  CannotSignReason: string | null;
  SignedByMember: boolean;
  Signatures: SignaturePointSignatureData[];
}

/** `POST Signatures/SignPoint` body. */
export interface SignPointInput {
  Kind: number;
  SubjectId: string;
  /** The content hash the member saw (optional; a mismatch answers 409). */
  ArtifactSha256?: string | null;
}

/** `GET Signatures/GetMyPendingSignatures` row: a member step whose turn it is, in an open request. */
export interface PendingSignatureData {
  SignatureRequestId: number;
  SignatureRequestSignerId: number;
  SubjectKind: number;
  SubjectId: string;
  Title: string | null;
  Role: number;
  StepLabel: string | null;
  /** 1 attest (session), 2 step-up. */
  RequiredLevel: number;
  ExpiresOn: string;
  ContentCode: string | null;
}

/** One step of a request as the member sees it (outside signers show the printed name only, never a contact). */
export interface SignatureStepSignerData {
  SignatureRequestSignerId: number;
  Order: number;
  Role: number;
  /** `SignatureSignerKind`. */
  Kind: number;
  StepLabel: string | null;
  Name: string | null;
  AnyEligibleMember: boolean;
  Level: number;
  /** `SignatureSignerStatus`. */
  Status: number;
  SignedOn: string | null;
  IsTurn: boolean;
}

/** `GET Signatures/GetSignatureStep` data: one request, the statement every signature binds to and the member's step. */
export interface SignatureStepData {
  SignatureRequestId: number;
  SubjectKind: number;
  SubjectId: string;
  Title: string | null;
  /** `SignatureRequestStatus`. */
  Status: number;
  Ordered: boolean;
  /** `SignatureChannel` of the external steps. */
  Channel: number;
  ExpiresOn: string;
  /** The revision hash every signature of the request binds to. */
  ArtifactSha256: string | null;
  ContentCode: string | null;
  StatementText: string | null;
  ConsentText: string | null;
  ConsentVersion: string | null;
  /** The subject's hash now; when it differs from `ArtifactSha256` the request can no longer be signed. */
  CurrentRevisionSha256: string | null;
  MySignerId: number | null;
  MyLevel: number | null;
  CanSign: boolean;
  /** None, NotYourTurn, NotEligible, NotASigner, RevisionChanged, RequestClosed… */
  Blocked: string | null;
  Steps: SignatureStepSignerData[];
}

/** `POST Signatures/SignStep` / `DeclineStep` body. */
export interface SignatureStepInput {
  SignatureRequestId: number;
  /** The member's step (null: the step whose turn it is). */
  SignatureRequestSignerId?: number | null;
  /** DeclineStep only. */
  Reason?: string | null;
}

/** `POST Signatures/SignStep` / `DeclineStep` data (also the body of a 400 / 409 refusal). */
export interface SignatureStepOutcomeData {
  Succeeded: boolean;
  /** `SignatureRefusal` name. */
  Refusal: string | null;
  SignatureRequestId: number | null;
  RequestStatus: number | null;
  SignatureRecordId: number | null;
}

/** A subject's external-signer request (the contact masked). */
export interface SubjectSignatureRequestData {
  SignatureRequestId: number;
  Status: number;
  Channel: number;
  ExpiresOn: string;
  CompletedOn: string | null;
  /** Masked ("j***@example.com"); the full contact never leaves the server. */
  ContactMasked: string | null;
}

/** A subject's signature. */
export interface SubjectSignatureData {
  SignatureRecordId: number;
  SignerName: string | null;
  Level: number;
  Method: number;
  SignedOn: string;
  ArtifactSha256: string | null;
  /** `SignatureVerificationState`. */
  State: number;
}

/** `GET Signatures/GetSubjectSignatures` data: the subject's requests and signatures and the current revision hash. */
export interface SubjectSignaturesData {
  Kind: number;
  SubjectId: string;
  CurrentRevisionSha256: string | null;
  RemoteAvailable: boolean;
  /** The sealed PDF of the latest completed request (opened on the web). */
  SealedDocumentId: number | null;
  Requests: SubjectSignatureRequestData[];
  Signatures: SubjectSignatureData[];
  /** The subject takes a "signed on paper" attestation (RecordPaperSignature); absent on servers from before 2026-12-07. */
  PaperAvailable?: boolean;
  /** The member attestations that someone signed a paper copy, newest first (same shape as `Signatures`; `State` 0 = still valid). */
  PaperAttestations?: SubjectSignatureData[];
}

/** `GET Signatures/GetSigningArtifact` data: what an in-person capture binds to. */
export interface SigningArtifactData {
  Kind: number;
  SubjectId: string;
  Title: string | null;
  RevisionId: string | null;
  RevisionSha256: string | null;
  ContentCode: string | null;
  StatementText: string | null;
  ConsentText: string | null;
  ConsentVersion: string | null;
}

/** `POST Signatures/CaptureOffline` body: an in-person capture made on the device, accepted only at the bound revision. */
export interface CaptureOfflineInput {
  Kind: number;
  SubjectId: string;
  /** The revision hash the device showed (from GetSigningArtifact while online). */
  BoundRevisionSha256: string;
  PrintedName: string;
  /** `data:image/png;base64,…` (at most 512 KB). */
  SignatureImage: string;
  WitnessName?: string | null;
  Role?: number | null;
  CapturedOnUtc?: string | null;
  DeviceInfo?: string | null;
  /** S3: the ordered request whose external step this capture answers. */
  SignatureRequestId?: number | null;
  /** S3: the external step; null takes the first external step whose turn it is. */
  SignatureRequestSignerId?: number | null;
}

/** `POST Signatures/CaptureOffline` data (also the body of a 400 / 409 refusal). */
export interface CaptureOfflineData {
  Succeeded: boolean;
  Refusal: string | null;
  SignatureRequestId: number | null;
  SignatureRecordId: number | null;
  SealedDocumentId: number | null;
}

/**
 * `POST Signatures/RecordPaperSignature` body: the name of the person who signed a paper copy, recorded with the member's own L1
 * attestation (it is never that person's signature). Supported kinds: TimeReport, RecordsInspection.
 */
export interface RecordPaperSignatureInput {
  Kind: number;
  SubjectId: string;
  /** Up to 200 characters. */
  SignerName: string;
  /** The revision hash the app showed (`CurrentRevisionSha256`); a subject that changed since answers 409. */
  BoundRevisionSha256?: string | null;
}

/** Why a paper attestation was refused: these, or a signature outcome name (StepUpRequired, PasskeyRequired, InvalidRequest…). */
export const PaperSignatureError = { NameRequired: 'paper_signer_name_required', NotRecorded: 'paper_signer_not_recorded' } as const;

/** `POST Signatures/RecordPaperSignature` data (also the body of a 400 refusal). */
export interface PaperSignatureData {
  Succeeded: boolean;
  /** `PaperSignatureError` or a signature outcome name. */
  Error: string | null;
  SignatureRecordId: number | null;
}
