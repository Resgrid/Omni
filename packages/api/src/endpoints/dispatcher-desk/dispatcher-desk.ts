import {
  type DispatcherAwayInput,
  type DispatcherBreakIdInput,
  type DispatcherBreaksResult,
  type DispatcherCallbackNumberInput,
  type DispatcherCompleteInput,
  type DispatcherCoverageResult,
  type DispatcherDeclineInput,
  DispatcherDeskActionResult,
  type DispatcherDeskConfigResult,
  type DispatcherDeskResult,
  type DispatcherDeviceInput,
  type DispatcherEndBreakInput,
  type DispatcherIntakeReviewResult,
  type DispatcherItemInput,
  type DispatcherLanguageProfile,
  type DispatcherLanguageSettings,
  type DispatcherLanguageSettingsInput,
  type DispatcherLinkCallInput,
  type DispatcherMessageInput,
  type DispatcherPlanBreaksInput,
  type DispatcherQueueItemDetailResult,
  type DispatcherQueueResult,
  type DispatcherReporterLanguageInput,
  type DispatcherSaveBreakInput,
  type DispatcherShiftLanguageInput,
  type DispatcherShiftLanguageOverride,
  type DispatcherSignInInput,
  type DispatcherStartBreakInput,
  type DispatcherStatsResult,
  type DispatcherTransferInput,
  type DispatcherVoiceInput,
  type GuidedVoiceReport,
  type HostedLiveCaptionStatus,
  type HostedSmsLanguageState,
  type HostedSmsOperatorReview,
  type HostedSmsReplyPreview,
  type HostedSmsReplyStatus,
  type HostedSmsTranslation,
  type HostedVoicePlaybackStatus,
  type HostedVoiceReplyPreview,
  type PrivateVoiceHandoffAction,
  type PrivateVoiceHandoffStatus,
  type ReporterLocationInput,
  type ReporterLocationState,
  type ShiftDayDispatcherInput,
  type ShiftDispatchersResult,
} from '@resgrid/models';

import { type ApiContext, defineEndpoints, errorBodyString, joinUrl, request, type RequestOptions, toApiError } from '../../core';

/**
 * Core v4 endpoints of the dispatcher desk (`DispatcherDesk`, Core M0324, dispatchers-on-duty plan §4): the board, the
 * routed work queue and its items, presence (sign in, away, heartbeat), the Dispatch-only push subscriber, breaks and
 * coverage, and the shift day dispatch rosters. Every POST answers `DispatcherDeskActionResult` (a refusal names its
 * `DispatcherDeskErrors` value in `Error`). Nothing is cached: the desk acts on what is current. The contract test checks
 * every entry against Swagger.
 */
export const dispatcherDeskEndpoints = defineEndpoints('dispatcher-desk', {
  getVoiceCaptionStatus: { method: 'GET', path: '/HostedVoiceCaptions/Status', query: ['itemId', 'locale', 'sessionId', 'afterRevision'] },
  voiceCaptionStart: { method: 'POST', path: '/HostedVoiceCaptions/Start', body: 'json' },
  voiceCaptionStop: { method: 'POST', path: '/HostedVoiceCaptions/Stop', body: 'json' },
  acknowledgeVoiceCaptionRender: { method: 'POST', path: '/HostedVoiceCaptions/Rendered', body: 'json' },
  getVoiceReplyNotice: { method: 'GET', path: '/HostedDispatchVoiceReplies/Notice', query: ['itemId', 'locale'] },
  previewVoiceReply: { method: 'POST', path: '/HostedDispatchVoiceReplies/Preview', body: 'json' },
  speakVoiceReply: { method: 'POST', path: '/HostedDispatchVoiceReplies/Speak', body: 'json' },
  stopVoiceReplies: { method: 'POST', path: '/HostedDispatchVoiceReplies/OriginalOnly', body: 'json' },
  getVoiceHandoffStatus: { method: 'GET', path: '/PrivateVoiceHandoff/Status', query: ['itemId'] },
  voiceHandoffInvite: { method: 'POST', path: '/PrivateVoiceHandoff/Invite', body: 'json' },
  voiceHandoffConfirm: { method: 'POST', path: '/PrivateVoiceHandoff/Confirm', body: 'json' },
  voiceHandoffCancel: { method: 'POST', path: '/PrivateVoiceHandoff/Cancel', body: 'json' },
  voiceHandoffStopRecording: { method: 'POST', path: '/PrivateVoiceHandoff/StopRecording', body: 'json' },
  getIntakeEvidence: { method: 'GET', path: '/HostedDispatchVoiceEvidence/Timeline', query: ['callId', 'channel', 'afterTime', 'afterKey', 'afterRevision', 'speaker', 'question', 'flaggedOnly'] },
  postIntakeEvidenceReview: { method: 'POST', path: '/HostedDispatchVoiceEvidence/ReviewTimeline', query: ['callId'], body: 'json' },
  getIntakeVoiceAudio: { method: 'GET', path: '/HostedDispatchVoiceEvidence/OriginalAudio', query: ['callId', 'voiceId', 'revision'], responseType: 'arraybuffer' },
  getIntakeCaptionAudio: { method: 'GET', path: '/HostedDispatchVoiceEvidence/CaptionAudio', query: ['callId', 'session', 'startSeconds'], responseType: 'arraybuffer' },
  getSiteHandoffBrief: { method: 'GET', path: '/HostedDispatchVoiceEvidence/SiteHandoff', query: ['callId'] },
  writeSiteHandoffBrief: { method: 'POST', path: '/HostedDispatchVoiceEvidence/SiteHandoff', query: ['callId'], body: 'json' },
  getGuidedVoiceReport: { method: 'GET', path: '/HostedDispatchVoiceEvidence/DeskReport', query: ['itemId'] },
  getHostedSmsStatus: { method: 'GET', path: '/HostedDispatchSms/Status', query: ['itemId'] },
  reviewHostedSms: { method: 'POST', path: '/HostedDispatchSms/Review', body: 'json' },
  hostedSmsAcknowledge: { method: 'POST', path: '/HostedDispatchSms/Acknowledge', body: 'json' },
  hostedSmsRequest: { method: 'POST', path: '/HostedDispatchSms/RequestReporter', body: 'json' },
  hostedSmsOriginalOnly: { method: 'POST', path: '/HostedDispatchSms/OriginalOnly', body: 'json' },
  previewHostedSmsReply: { method: 'POST', path: '/HostedDispatchSms/PreviewReply', body: 'json' },
  getHostedSmsReplyStatus: { method: 'GET', path: '/HostedDispatchSms/ReplyStatus', query: ['itemId', 'id'] },
  sendHostedSmsReply: { method: 'POST', path: '/HostedDispatchSms/SendReply', body: 'json' },
  getReporterLocation: { method: 'GET', path: '/ReporterLocation/Status', query: ['itemId'] },
  locationRequest: { method: 'POST', path: '/ReporterLocation/Request', body: 'json' },
  locationRevoke: { method: 'POST', path: '/ReporterLocation/Revoke', body: 'json' },
  locationApply: { method: 'POST', path: '/ReporterLocation/ApplyIncidentPoint', body: 'json' },
  locationReview: { method: 'POST', path: '/ReporterLocation/Review', body: 'json' },
  getVoiceReplyPlayback: { method: 'GET', path: '/HostedDispatchVoiceReplies/Playback', query: ['itemId', 'id'] },
  cancelVoiceReplyPlayback: { method: 'POST', path: '/HostedDispatchVoiceReplies/Cancel', body: 'json' },
  translateHostedSms: { method: 'POST', path: '/HostedDispatchSms/Translate', body: 'json' },
  getDispatcherLanguageSettings: { method: 'GET', path: '/DispatcherLanguages/Get', query: ['userId'] },
  saveDispatcherLanguageSettings: { method: 'POST', path: '/DispatcherLanguages/Save', body: 'json' },
  saveDispatcherShiftLanguage: { method: 'POST', path: '/DispatcherLanguages/SaveShiftOverride', body: 'json' },
  setDispatcherReporterLanguage: { method: 'POST', path: '/DispatcherDesk/SetReporterLanguage', body: 'json' },
  dismissDispatcherLanguageMatch: { method: 'POST', path: '/DispatcherDesk/DismissLanguageMatch', body: 'json' },
  getDispatcherDesk: { method: 'GET', path: '/DispatcherDesk/GetDesk' },
  getDispatcherIntakeReview: { method: 'GET', path: '/DispatcherDesk/IntakeReview', query: ['reviewId'] },
  completeDispatcherIntakeReview: { method: 'POST', path: '/DispatcherDesk/CompleteIntakeReview', body: 'json' },
  getDispatcherQueue: { method: 'GET', path: '/DispatcherDesk/GetQueue' },
  getDispatcherQueueItem: { method: 'GET', path: '/DispatcherDesk/GetItem', query: ['itemId'] },
  getDispatcherCoverage: { method: 'GET', path: '/DispatcherDesk/GetCoverage', query: ['from', 'to', 'slotMinutes'] },
  getDispatcherBreaks: { method: 'GET', path: '/DispatcherDesk/GetBreaks', query: ['from', 'to'] },
  getShiftDispatchers: { method: 'GET', path: '/DispatcherDesk/GetShiftDispatchers', query: ['shiftId', 'shiftDayId'] },
  getDispatcherStats: { method: 'GET', path: '/DispatcherDesk/GetStats', query: ['from', 'to'] },
  getDispatcherDeskConfig: { method: 'GET', path: '/DispatcherDesk/GetConfig' },
  signInToDispatcherDesk: { method: 'POST', path: '/DispatcherDesk/SignIn', body: 'json' },
  signOffDispatcherDesk: { method: 'POST', path: '/DispatcherDesk/SignOff' },
  sendDispatcherDeskHeartbeat: { method: 'POST', path: '/DispatcherDesk/Heartbeat' },
  setDispatcherAvailable: { method: 'POST', path: '/DispatcherDesk/SetAvailable' },
  setDispatcherAway: { method: 'POST', path: '/DispatcherDesk/SetAway', body: 'json' },
  setDispatcherCallbackNumber: { method: 'POST', path: '/DispatcherDesk/SetCallbackNumber', body: 'json' },
  registerDispatcherDeskDevice: { method: 'POST', path: '/DispatcherDesk/RegisterDevice', body: 'json' },
  unregisterDispatcherDeskDevice: { method: 'POST', path: '/DispatcherDesk/UnregisterDevice', body: 'json' },
  acceptDispatcherItem: { method: 'POST', path: '/DispatcherDesk/AcceptItem', body: 'json' },
  declineDispatcherItem: { method: 'POST', path: '/DispatcherDesk/DeclineItem', body: 'json' },
  releaseDispatcherItem: { method: 'POST', path: '/DispatcherDesk/ReleaseItem', body: 'json' },
  transferDispatcherItem: { method: 'POST', path: '/DispatcherDesk/TransferItem', body: 'json' },
  completeDispatcherItem: { method: 'POST', path: '/DispatcherDesk/CompleteItem', body: 'json' },
  linkDispatcherItemCall: { method: 'POST', path: '/DispatcherDesk/LinkCall', body: 'json' },
  sendDispatcherMessage: { method: 'POST', path: '/DispatcherDesk/SendMessage', body: 'json' },
  addDispatcherNote: { method: 'POST', path: '/DispatcherDesk/AddNote', body: 'json' },
  connectDispatcherVoice: { method: 'POST', path: '/DispatcherDesk/ConnectVoice', body: 'json' },
  callBackDispatcherCaller: { method: 'POST', path: '/DispatcherDesk/CallBack', body: 'json' },
  saveDispatcherBreak: { method: 'POST', path: '/DispatcherDesk/SaveBreak', body: 'json' },
  cancelDispatcherBreak: { method: 'POST', path: '/DispatcherDesk/CancelBreak', body: 'json' },
  startDispatcherBreak: { method: 'POST', path: '/DispatcherDesk/StartBreak', body: 'json' },
  endDispatcherBreak: { method: 'POST', path: '/DispatcherDesk/EndBreak', body: 'json' },
  planDispatcherBreaks: { method: 'POST', path: '/DispatcherDesk/PlanBreaks', body: 'json' },
  signupToDispatchForDay: { method: 'POST', path: '/DispatcherDesk/SignupForDay', body: 'json' },
  withdrawFromDispatchDay: { method: 'POST', path: '/DispatcherDesk/WithdrawFromDay', body: 'json' },
  assignDispatcherToDay: { method: 'POST', path: '/DispatcherDesk/AssignToDay', body: 'json' },
  removeDispatcherFromDay: { method: 'POST', path: '/DispatcherDesk/RemoveFromDay', body: 'json' },
});

const E = dispatcherDeskEndpoints;

export const getDispatcherIntakeReview = (ctx: ApiContext, reviewId: string): Promise<DispatcherIntakeReviewResult> => request(ctx, E.getDispatcherIntakeReview, { params: { reviewId } });

export const completeDispatcherIntakeReview = (ctx: ApiContext, reviewId: string): Promise<DispatcherDeskActionResult> => request(ctx, E.completeDispatcherIntakeReview, { body: { ReviewId: reviewId } });

/** A window of two ISO-8601 UTC instants; both left out = today in the department's time zone. */
export interface DispatcherDeskWindow {
  from?: string;
  to?: string;
}

/** The coverage timeline window and slot length (minutes; the server's default when left out). */
export interface DispatcherCoverageQuery extends DispatcherDeskWindow {
  slotMinutes?: number;
}

/** The whole board: config, me, members, the queue, my breaks and the coverage counts. `GET /DispatcherDesk/GetDesk`. */
export const getDispatcherDesk = (ctx: ApiContext, options?: RequestOptions): Promise<DispatcherDeskResult> => request<DispatcherDeskResult>(ctx, E.getDispatcherDesk, {}, options);

/** The open work the caller can see (queued, offered, accepted). `GET /DispatcherDesk/GetQueue`. */
export const getDispatcherQueue = (ctx: ApiContext, options?: RequestOptions): Promise<DispatcherQueueResult> => request<DispatcherQueueResult>(ctx, E.getDispatcherQueue, {}, options);

/** One item with its history and conversation. `GET /DispatcherDesk/GetItem`. */
export const getDispatcherQueueItem = (ctx: ApiContext, params: { itemId: string }, options?: RequestOptions): Promise<DispatcherQueueItemDetailResult> =>
  request<DispatcherQueueItemDetailResult>(ctx, E.getDispatcherQueueItem, { params }, options);

/** Duty windows, breaks and coverage slots for the team timeline. `GET /DispatcherDesk/GetCoverage`. */
export const getDispatcherCoverage = (ctx: ApiContext, params: DispatcherCoverageQuery = {}, options?: RequestOptions): Promise<DispatcherCoverageResult> =>
  request<DispatcherCoverageResult>(ctx, E.getDispatcherCoverage, { params }, options);

/** The caller's breaks in a window. `GET /DispatcherDesk/GetBreaks`. */
export const getDispatcherBreaks = (ctx: ApiContext, params: DispatcherDeskWindow = {}, options?: RequestOptions): Promise<DispatcherBreaksResult> =>
  request<DispatcherBreaksResult>(ctx, E.getDispatcherBreaks, { params }, options);

/** A shift's dispatcher settings and its standing or day roster. `GET /DispatcherDesk/GetShiftDispatchers`. */
export const getShiftDispatchers = (ctx: ApiContext, params: { shiftId: number; shiftDayId?: number }, options?: RequestOptions): Promise<ShiftDispatchersResult> =>
  request<ShiftDispatchersResult>(ctx, E.getShiftDispatchers, { params }, options);

/** Activity per dispatcher over a window (supervisors). `GET /DispatcherDesk/GetStats`. */
export const getDispatcherStats = (ctx: ApiContext, params: DispatcherDeskWindow = {}, options?: RequestOptions): Promise<DispatcherStatsResult> =>
  request<DispatcherStatsResult>(ctx, E.getDispatcherStats, { params }, options);

/** The department's desk settings. `GET /DispatcherDesk/GetConfig`. */
export const getDispatcherDeskConfig = (ctx: ApiContext, options?: RequestOptions): Promise<DispatcherDeskConfigResult> => request<DispatcherDeskConfigResult>(ctx, E.getDispatcherDeskConfig, {}, options);

/**
 * A desk refusal Core answers with an HTTP error status (a 4xx whose body names the `DispatcherDeskErrors` value) reads
 * the same as one it answers with 200: an action result with `Success` false and the `Error` name (Core answers
 * `NotADispatcher` as a 403 with a desk body). Anything else (no answer, 5xx, a 401 whatever its body, a 404 without a
 * desk body from a Core that has no desk) is thrown as the `ApiError` it is, so session handling still sees a 401.
 */
const asDeskAnswer = async (send: () => Promise<DispatcherDeskActionResult>): Promise<DispatcherDeskActionResult> => {
  try {
    return await send();
  } catch (error) {
    const apiError = toApiError(error);
    const status = apiError.status ?? 500;
    const refused = apiError.kind === 'http' && status < 500 && status !== 401;
    const refusal = refused ? errorBodyString(apiError, 'Error') : undefined;

    if (!refusal) throw apiError;
    const result = new DispatcherDeskActionResult();
    result.Status = 'failure';
    result.Error = refusal;

    return result;
  }
};

/**
 * Desk writes route the department's queue inside the request (sign-in, available, end of break, release, decline can
 * each hand out an offer before answering), so they get longer than the client's read default before giving up on an
 * answer that may still be coming.
 */
export const DESK_WRITE_TIMEOUT_MS = 30_000;

const post =
  <B>(definition: (typeof E)[keyof typeof E]) =>
  (ctx: ApiContext, body: B, options?: RequestOptions): Promise<DispatcherDeskActionResult> =>
    asDeskAnswer(() => request<DispatcherDeskActionResult>(ctx, definition, { body }, { timeoutMs: DESK_WRITE_TIMEOUT_MS, ...options }));

const postEmpty =
  (definition: (typeof E)[keyof typeof E]) =>
  (ctx: ApiContext, options?: RequestOptions): Promise<DispatcherDeskActionResult> =>
    asDeskAnswer(() => request<DispatcherDeskActionResult>(ctx, definition, {}, { timeoutMs: DESK_WRITE_TIMEOUT_MS, ...options }));

/** Signs in to the desk (on a shift, or unscheduled where allowed). `POST /DispatcherDesk/SignIn`. */
export const signInToDispatcherDesk = post<DispatcherSignInInput>(E.signInToDispatcherDesk);

/** Signs off the desk; held work goes back to the queue. `POST /DispatcherDesk/SignOff`. */
export const signOffDispatcherDesk = postEmpty(E.signOffDispatcherDesk);

/** "Still here" while the app is in the foreground. `POST /DispatcherDesk/Heartbeat`. */
export const sendDispatcherDeskHeartbeat = postEmpty(E.sendDispatcherDeskHeartbeat);

/** Back to taking work (from Away). `POST /DispatcherDesk/SetAvailable`. */
export const setDispatcherAvailable = postEmpty(E.setDispatcherAvailable);

/** Signed in but not taking routed work for now. `POST /DispatcherDesk/SetAway`. */
export const setDispatcherAway = post<DispatcherAwayInput>(E.setDispatcherAway);

/** The number the desk rings to connect a held caller. `POST /DispatcherDesk/SetCallbackNumber`. */
export const setDispatcherCallbackNumber = post<DispatcherCallbackNumberInput>(E.setDispatcherCallbackNumber);

/** Puts this device's push token on the Dispatch-only desk subscriber. `POST /DispatcherDesk/RegisterDevice`. */
export const registerDispatcherDeskDevice = post<DispatcherDeviceInput>(E.registerDispatcherDeskDevice);

/** Takes this device's push token off the desk subscriber. `POST /DispatcherDesk/UnregisterDevice`. */
export const unregisterDispatcherDeskDevice = post<DispatcherDeviceInput>(E.unregisterDispatcherDeskDevice);

/** Takes an item offered to the caller, or one waiting in the queue. `POST /DispatcherDesk/AcceptItem`. */
export const acceptDispatcherItem = post<DispatcherItemInput>(E.acceptDispatcherItem);

/** Turns an offer down; it goes to the next dispatcher. `POST /DispatcherDesk/DeclineItem`. */
export const declineDispatcherItem = post<DispatcherDeclineInput>(E.declineDispatcherItem);

/** Puts held work back in the queue. `POST /DispatcherDesk/ReleaseItem`. */
export const releaseDispatcherItem = post<DispatcherItemInput>(E.releaseDispatcherItem);

/** Hands held work to another on-duty dispatcher. `POST /DispatcherDesk/TransferItem`. */
export const transferDispatcherItem = post<DispatcherTransferInput>(E.transferDispatcherItem);

/** Finishes an item with an outcome. `POST /DispatcherDesk/CompleteItem`. */
export const completeDispatcherItem = post<DispatcherCompleteInput>(E.completeDispatcherItem);

/** Links the call created from a conversation to it. `POST /DispatcherDesk/LinkCall`. */
export const linkDispatcherItemCall = post<DispatcherLinkCallInput>(E.linkDispatcherItemCall);

/** Replies on the item's channel (text, email, chat). `POST /DispatcherDesk/SendMessage`. */
export const sendDispatcherMessage = post<DispatcherMessageInput>(E.sendDispatcherMessage);

/** Adds a desk note (never sent). `POST /DispatcherDesk/AddNote`. */
export const addDispatcherNote = post<DispatcherMessageInput>(E.addDispatcherNote);

/** Rings the dispatcher's phone and bridges the held caller. `POST /DispatcherDesk/ConnectVoice`. */
export const connectDispatcherVoice = post<DispatcherVoiceInput>(E.connectDispatcherVoice);

/** Calls an abandoned caller back through the desk. `POST /DispatcherDesk/CallBack`. */
export const callBackDispatcherCaller = post<DispatcherVoiceInput>(E.callBackDispatcherCaller);

/** Plans (or changes) a break. `POST /DispatcherDesk/SaveBreak`. */
export const saveDispatcherBreak = post<DispatcherSaveBreakInput>(E.saveDispatcherBreak);

/** Removes a planned break. `POST /DispatcherDesk/CancelBreak`. */
export const cancelDispatcherBreak = post<DispatcherBreakIdInput>(E.cancelDispatcherBreak);

/** Starts a planned break, or takes one now. `POST /DispatcherDesk/StartBreak`. */
export const startDispatcherBreak = post<DispatcherStartBreakInput>(E.startDispatcherBreak);

/** Ends a break ("I'm back"). `POST /DispatcherDesk/EndBreak`. */
export const endDispatcherBreak = post<DispatcherEndBreakInput>(E.endDispatcherBreak);

/** Staggers a shift day's break plan across its dispatchers. `POST /DispatcherDesk/PlanBreaks`. */
export const planDispatcherBreaks = post<DispatcherPlanBreaksInput>(E.planDispatcherBreaks);

/** Signs the caller up to dispatch on a shift day. `POST /DispatcherDesk/SignupForDay`. */
export const signupToDispatchForDay = post<ShiftDayDispatcherInput>(E.signupToDispatchForDay);

/** `POST /DispatcherDesk/WithdrawFromDay`. */
export const withdrawFromDispatchDay = post<ShiftDayDispatcherInput>(E.withdrawFromDispatchDay);

/** A shift manager puts a dispatcher on a shift day. `POST /DispatcherDesk/AssignToDay`. */
export const assignDispatcherToDay = post<ShiftDayDispatcherInput>(E.assignDispatcherToDay);

/** `POST /DispatcherDesk/RemoveFromDay`. */
export const removeDispatcherFromDay = post<ShiftDayDispatcherInput>(E.removeDispatcherFromDay);

/** The ended session the desk device registration belongs to (the sign-out hook contract: called directly, never through the API client). */
export interface EndedSessionRequest {
  /** The API base (`…/api/v4`) of the session that signed out. */
  baseUrl: string;
  accessToken: string;
  timeoutMs?: number;
}

/**
 * Takes this device's token off the desk subscriber as a session that has just signed out. The API client has already
 * stopped acting for that session (its 401 handling would re-enter sign-out), so this goes straight to the server with
 * the session's token. Quiet by design: it resolves whether or not the server took it.
 */
export const unregisterDispatcherDeskDeviceForEndedSession = async (session: EndedSessionRequest, body: DispatcherDeviceInput): Promise<boolean> => {
  const controller = typeof AbortController === 'undefined' ? null : new AbortController();
  const timer = controller ? setTimeout(() => controller.abort(), session.timeoutMs ?? 3000) : null;

  try {
    const init: RequestInit = { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.accessToken}` }, body: JSON.stringify(body) };

    if (controller) init.signal = controller.signal;
    const response = await fetch(joinUrl(session.baseUrl, E.unregisterDispatcherDeskDevice.path), init);

    return response.ok;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
};

/** Current declarations and supported languages. This request is scoped to the active department. */
export const getDispatcherLanguageSettings = (ctx: ApiContext, params: { userId?: string } = {}, options?: RequestOptions): Promise<DispatcherLanguageSettings> =>
  request<DispatcherLanguageSettings>(ctx, E.getDispatcherLanguageSettings, { params }, options);

export const saveDispatcherLanguageSettings = (ctx: ApiContext, body: DispatcherLanguageSettingsInput, options?: RequestOptions): Promise<DispatcherLanguageProfile> =>
  request<DispatcherLanguageProfile>(ctx, E.saveDispatcherLanguageSettings, { body }, options);

export const saveDispatcherShiftLanguage = (ctx: ApiContext, body: DispatcherShiftLanguageInput): Promise<DispatcherShiftLanguageOverride> => request(ctx, E.saveDispatcherShiftLanguage, { body });

export const setDispatcherReporterLanguage = (ctx: ApiContext, body: DispatcherReporterLanguageInput, options?: RequestOptions): Promise<DispatcherDeskActionResult> =>
  asDeskAnswer(() => request<DispatcherDeskActionResult>(ctx, E.setDispatcherReporterLanguage, { body }, options));

export const dismissDispatcherLanguageMatch = (ctx: ApiContext, body: DispatcherItemInput, options?: RequestOptions): Promise<DispatcherDeskActionResult> =>
  asDeskAnswer(() => request<DispatcherDeskActionResult>(ctx, E.dismissDispatcherLanguageMatch, { body }, options));

export interface IntakeEvidenceCursor {
  RecordedOnUtc: string;
  SubjectKey: string;
  Revision: number;
  OriginCallId?: number;
}

export interface IntakeEvidenceEntry {
  Source: IntakeEvidenceCursor;
  Channel: string;
  Outcome?: string;
  Original?: string;
  Translation?: string;
  ActorId?: string;
  Question?: string;
  Speaker?: string;
  HasAudio: boolean;
  AudioSource?: string;
  AudioOffsetSeconds?: number;
  ReviewRevision: number;
}

export interface IntakeEvidencePage {
  Entries: readonly IntakeEvidenceEntry[];
  Next?: IntakeEvidenceCursor;
}

export interface IntakeEvidenceFilter {
  speaker?: string;
  question?: string;
  flaggedOnly?: boolean;
}

export interface IntakeEvidenceReview {
  Source: IntakeEvidenceCursor;
  ExpectedRevision: number;
  Action: 1 | 2 | 3 | 4;
  ReviewerId?: string;
  Detail: string;
  ChangesDispatchedFact: boolean;
}

export interface SiteHandoffBrief {
  Revision: number;
  Summary?: string;
  Recipient?: string;
  OutstandingQuestions?: string;
  AcknowledgedBy?: string;
}

export interface SiteHandoffInput {
  Revision: number;
  Summary?: string;
  Recipient?: string;
  Outstanding?: string;
  AcknowledgedBy?: string;
}

export const getIntakeEvidence = (ctx: ApiContext, callId: number, channel?: string, cursor?: IntakeEvidenceCursor, filter?: IntakeEvidenceFilter): Promise<IntakeEvidencePage> =>
  request(ctx, E.getIntakeEvidence, { params: { callId, channel, afterTime: cursor?.RecordedOnUtc, afterKey: cursor?.SubjectKey, afterRevision: cursor?.Revision, ...filter } });

export const postIntakeEvidenceReview = (ctx: ApiContext, callId: number, body: IntakeEvidenceReview): Promise<void> => request(ctx, E.postIntakeEvidenceReview, { params: { callId }, body });

export const getIntakeVoiceAudio = (ctx: ApiContext, callId: number, voiceId: string, revision: number, signal?: AbortSignal): Promise<ArrayBuffer> =>
  request(ctx, E.getIntakeVoiceAudio, { params: { callId, voiceId, revision } }, { signal });

export const getIntakeCaptionAudio = (ctx: ApiContext, callId: number, session: string, startSeconds?: number, signal?: AbortSignal): Promise<ArrayBuffer> =>
  request(ctx, E.getIntakeCaptionAudio, { params: { callId, session, startSeconds } }, { signal });

export const getIntakeEvidenceAudio = (ctx: ApiContext, callId: number, entry: IntakeEvidenceEntry, signal?: AbortSignal): Promise<ArrayBuffer> => {
  if (!entry.AudioSource) throw new Error('This timeline entry has no source audio.');
  const origin = entry.Source.OriginCallId ?? callId;

  return entry.Channel === 'captions' ? getIntakeCaptionAudio(ctx, origin, entry.AudioSource, entry.AudioOffsetSeconds, signal) : getIntakeVoiceAudio(ctx, origin, entry.AudioSource, entry.Source.Revision, signal);
};

export const getSiteHandoffBrief = (ctx: ApiContext, callId: number): Promise<SiteHandoffBrief> => request(ctx, E.getSiteHandoffBrief, { params: { callId } });

export const writeSiteHandoffBrief = (ctx: ApiContext, callId: number, body: SiteHandoffInput): Promise<void> => request(ctx, E.writeSiteHandoffBrief, { params: { callId }, body });

export const getGuidedVoiceReport = (ctx: ApiContext, itemId: string): Promise<GuidedVoiceReport> => request(ctx, E.getGuidedVoiceReport, { params: { itemId } });

export const getHostedSmsStatus = (ctx: ApiContext, itemId: string): Promise<HostedSmsLanguageState> => request(ctx, E.getHostedSmsStatus, { params: { itemId } });

export const reviewHostedSms = (ctx: ApiContext, ItemId: string, Locale: string): Promise<HostedSmsOperatorReview> => request(ctx, E.reviewHostedSms, { body: { ItemId, Locale } });

type HostedSmsAcknowledgment = { Challenge: string; Keys: string[] };

export const hostedSmsAcknowledge = (ctx: ApiContext, ItemId: string, acknowledgment?: HostedSmsAcknowledgment): Promise<void> => request(ctx, E.hostedSmsAcknowledge, { body: { ItemId, ...acknowledgment } });

export const hostedSmsRequest = (ctx: ApiContext, ItemId: string): Promise<void> => request(ctx, E.hostedSmsRequest, { body: { ItemId } });

export const hostedSmsOriginalOnly = (ctx: ApiContext, ItemId: string): Promise<void> => request(ctx, E.hostedSmsOriginalOnly, { body: { ItemId } });

export const changeHostedSms = (ctx: ApiContext, ItemId: string, action: 'request' | 'original' | 'acknowledge', acknowledgment?: HostedSmsAcknowledgment): Promise<void> => {
  switch (action) {
    case 'acknowledge':
      return hostedSmsAcknowledge(ctx, ItemId, acknowledgment);
    case 'request':
      return hostedSmsRequest(ctx, ItemId);
    case 'original':
      return hostedSmsOriginalOnly(ctx, ItemId);
  }
};

export const translateHostedSms = (ctx: ApiContext, ItemId: string, MessageId: string, Target: 'en' | 'es'): Promise<HostedSmsTranslation> =>
  request(ctx, E.translateHostedSms, { body: { ItemId, MessageId, Target, ConfirmedNoImmediateThreat: true } });

export const getVoiceHandoffStatus = (ctx: ApiContext, itemId: string): Promise<PrivateVoiceHandoffStatus> => request(ctx, E.getVoiceHandoffStatus, { params: { itemId } });

export const voiceHandoffInvite = (ctx: ApiContext, ItemId: string): Promise<void> => request(ctx, E.voiceHandoffInvite, { body: { ItemId, AudioConfirmed: false } });

export const voiceHandoffConfirm = (ctx: ApiContext, ItemId: string): Promise<void> => request(ctx, E.voiceHandoffConfirm, { body: { ItemId, AudioConfirmed: true } });

export const voiceHandoffCancel = (ctx: ApiContext, ItemId: string): Promise<void> => request(ctx, E.voiceHandoffCancel, { body: { ItemId, AudioConfirmed: false } });

export const voiceHandoffStopRecording = (ctx: ApiContext, ItemId: string): Promise<void> => request(ctx, E.voiceHandoffStopRecording, { body: { ItemId, AudioConfirmed: false } });

export const changeVoiceHandoff = (ctx: ApiContext, itemId: string, action: PrivateVoiceHandoffAction): Promise<void> =>
  ({ invite: voiceHandoffInvite, confirm: voiceHandoffConfirm, cancel: voiceHandoffCancel, stopRecording: voiceHandoffStopRecording })[action](ctx, itemId);

export const getVoiceReplyNotice = (ctx: ApiContext, itemId: string, locale: string): Promise<{ Text: string | null }> => request(ctx, E.getVoiceReplyNotice, { params: { itemId, locale } });

export const previewVoiceReply = (ctx: ApiContext, ItemId: string, Text: string, Locale: string): Promise<HostedVoiceReplyPreview> =>
  request(ctx, E.previewVoiceReply, { body: { ItemId, Text, Locale, AcknowledgedNotice: true, ConfirmedNoImmediateThreat: true } });

export const speakVoiceReply = (ctx: ApiContext, ItemId: string, Id: string): Promise<void> => request(ctx, E.speakVoiceReply, { body: { ItemId, Id, ConfirmedNoImmediateThreat: true } });

export const stopVoiceReplies = (ctx: ApiContext, ItemId: string): Promise<void> => request(ctx, E.stopVoiceReplies, { body: { ItemId } });

export const getVoiceCaptionStatus = (ctx: ApiContext, itemId: string, locale: string, sessionId?: string, afterRevision?: number): Promise<HostedLiveCaptionStatus> =>
  request(ctx, E.getVoiceCaptionStatus, { params: { itemId, locale, sessionId, afterRevision } });

export const acknowledgeVoiceCaptionRender = (ctx: ApiContext, ItemId: string, Receipt: string): Promise<void> => request(ctx, E.acknowledgeVoiceCaptionRender, { body: { ItemId, Receipt } });

export const voiceCaptionStart = (ctx: ApiContext, ItemId: string, Locale: string): Promise<void> =>
  request(ctx, E.voiceCaptionStart, { body: { ItemId, Locale, AcknowledgedNotice: true, ConfirmedNoImmediateThreat: true } });

export const voiceCaptionStop = (ctx: ApiContext, ItemId: string, Locale: string): Promise<void> =>
  request(ctx, E.voiceCaptionStop, { body: { ItemId, Locale, AcknowledgedNotice: false, ConfirmedNoImmediateThreat: false } });

export const changeVoiceCaptions = (ctx: ApiContext, itemId: string, locale: string, start: boolean): Promise<void> => (start ? voiceCaptionStart(ctx, itemId, locale) : voiceCaptionStop(ctx, itemId, locale));

export const previewHostedSmsReply = (ctx: ApiContext, ItemId: string, Text: string): Promise<HostedSmsReplyPreview> => request(ctx, E.previewHostedSmsReply, { body: { ItemId, Text, ConfirmedNoImmediateThreat: true } });

export const getHostedSmsReplyStatus = (ctx: ApiContext, itemId: string, id: string): Promise<{ Status: HostedSmsReplyStatus }> => request(ctx, E.getHostedSmsReplyStatus, { params: { itemId, id } });

export const sendHostedSmsReply = (ctx: ApiContext, ItemId: string, Id: string): Promise<{ Status: HostedSmsReplyStatus }> =>
  request(ctx, E.sendHostedSmsReply, { body: { ItemId, Id, ConfirmedNoImmediateThreat: true } });

export const getReporterLocation = (ctx: ApiContext, itemId: string): Promise<ReporterLocationState> => request(ctx, E.getReporterLocation, { params: { itemId } });

export const locationRequest = (ctx: ApiContext, body: ReporterLocationInput): Promise<ReporterLocationState> => request(ctx, E.locationRequest, { body });

export const locationRevoke = (ctx: ApiContext, body: ReporterLocationInput): Promise<ReporterLocationState> => request(ctx, E.locationRevoke, { body });

export const locationReview = (ctx: ApiContext, body: ReporterLocationInput): Promise<ReporterLocationState> => request(ctx, E.locationReview, { body });

export const locationApply = (ctx: ApiContext, body: ReporterLocationInput): Promise<ReporterLocationState> => request(ctx, E.locationApply, { body });

export const changeReporterLocation = (ctx: ApiContext, action: 'request' | 'revoke' | 'review' | 'apply', input: ReporterLocationInput): Promise<ReporterLocationState> =>
  ({ request: locationRequest, revoke: locationRevoke, review: locationReview, apply: locationApply })[action](ctx, input);

export const getVoiceReplyPlayback = (ctx: ApiContext, itemId: string, id?: string): Promise<HostedVoicePlaybackStatus> => request(ctx, E.getVoiceReplyPlayback, { params: { itemId, id } });

export const cancelVoiceReplyPlayback = (ctx: ApiContext, ItemId: string, Id: string): Promise<HostedVoicePlaybackStatus> => request(ctx, E.cancelVoiceReplyPlayback, { body: { ItemId, Id } });
