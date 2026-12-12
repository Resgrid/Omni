import { type ApiContext, defineEndpoints, request, type RequestOptions } from '../../core';

const queryKeys = ['product', 'variant', 'platform', 'locale', 'installedVersion', 'nativeVersion', 'channel', 'runtimeVersion', 'beforeVersion', 'cursor', 'take'] as const;

export interface ReleaseNoteTargetView {
  Platform: string;
  Available: boolean;
  AvailableFrom?: string | null;
  Destination?: string | null;
  Delivery?: string;
  NativeVersion?: string | null;
  Channel?: string | null;
  RuntimeVersion?: string | null;
}

export interface ReleaseNoteItemView {
  Key: string;
  Category: number | string;
  Title: string;
  BodyHtml: string;
  BodyText?: string;
  PagePath?: string | null;
  AppRoute?: string | null;
  LessonUrl?: string | null;
  DocsUrl?: string | null;
  MediaUrl?: string | null;
  AltText?: string | null;
  DueDate?: string | null;
  ResolvedIn?: string | null;
  AdminOnly?: boolean;
  Visibility?: string[];
}

export interface ReleaseNoteView {
  Product?: number | string;
  Variant: string;
  Version: string;
  Kind?: number | string;
  PublishedOn?: string;
  Title: string;
  SummaryHtml: string;
  SummaryText?: string;
  Unread: boolean;
  Security?: boolean;
  CoreBuild?: string | null;
  Installed?: boolean;
  Preview?: boolean;
  FeaturedDays?: number;
  Minutes?: number | null;
  Targets?: ReleaseNoteTargetView[];
  Items: ReleaseNoteItemView[];
}

export interface ReleaseUpdateView {
  Version: string;
  Security: boolean;
  Delivery: string;
  Destination: string | null;
}

export interface ReleaseNotesPage {
  Generation: number;
  Releases: ReleaseNoteView[];
  NextBeforeVersion: string | null;
  NextCursor?: string | null;
  UpdateAvailable: ReleaseUpdateView | null;
}

export interface ReleaseNotesApiResult {
  Data: ReleaseNotesPage | null;
  Status?: string;
}

export interface ReleaseNotesQueryParams {
  product?: string;
  variant?: string;
  platform?: string;
  locale?: string;
  installedVersion?: string;
  nativeVersion?: string;
  channel?: string;
  runtimeVersion?: string;
  beforeVersion?: string;
  cursor?: string;
  take?: number;
}

export interface ReleaseNoteDetailParams extends ReleaseNotesQueryParams {
  version: string;
}

export interface MarkReleaseNotesReadBody {
  scope?: ReleaseNotesQueryParams;
  version?: string | null;
  generation: number;
  all?: boolean;
}

export const releaseNotesEndpoints = defineEndpoints('release-notes', {
  getReleaseNotes: { method: 'GET', path: '/ReleaseNotes/GetReleases', query: queryKeys },
  getReleaseNote: { method: 'GET', path: '/ReleaseNotes/GetRelease', query: [...queryKeys, 'version'] },
  getWhatsNewReleases: { method: 'GET', path: '/ReleaseNotes/GetWhatsNew', query: queryKeys },
  markReleaseNotesRead: { method: 'POST', path: '/ReleaseNotes/MarkRead', body: 'json' },
});

const E = releaseNotesEndpoints;

/** Paged release history for the signed-in member and department. `GET /ReleaseNotes/GetReleases`. */
export const getReleaseNotes = (ctx: ApiContext, params: ReleaseNotesQueryParams = {}, options?: RequestOptions): Promise<ReleaseNotesApiResult> =>
  request<ReleaseNotesApiResult>(ctx, E.getReleaseNotes, { params }, options);

/** Single release note detail by calendar version. `GET /ReleaseNotes/GetRelease`. */
export const getReleaseNote = (ctx: ApiContext, params: ReleaseNoteDetailParams, options?: RequestOptions): Promise<ReleaseNotesApiResult> => request<ReleaseNotesApiResult>(ctx, E.getReleaseNote, { params }, options);

/** Unread highlights and update availability for the current client. `GET /ReleaseNotes/GetWhatsNew`. */
export const getWhatsNewReleases = (ctx: ApiContext, params: ReleaseNotesQueryParams = {}, options?: RequestOptions): Promise<ReleaseNotesApiResult> =>
  request<ReleaseNotesApiResult>(ctx, E.getWhatsNewReleases, { params }, options);

/** Marks a release (or all releases in scope) as read for the signed-in member. `POST /ReleaseNotes/MarkRead`. */
export const markReleaseNotesRead = (ctx: ApiContext, body: MarkReleaseNotesReadBody, options?: RequestOptions): Promise<ReleaseNotesApiResult> =>
  request<ReleaseNotesApiResult>(ctx, E.markReleaseNotesRead, { body }, options);
