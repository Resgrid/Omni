import type { AcknowledgeAnnouncementInput, AnnouncementActionResult, GetActiveAnnouncementsResult } from '@resgrid/models';

import { type ApiContext, defineEndpoints, request, type RequestOptions } from '../../core';

/**
 * Core v4 endpoints for department announcements (Announcements controller), the member's side only: publishing stays on the
 * web. A server without them answers 404. Nothing is cached. The contract test checks every entry against Swagger.
 */
export const announcementsEndpoints = defineEndpoints('announcements', {
  getActiveAnnouncements: { method: 'GET', path: '/Announcements/GetActive' },
  acknowledgeAnnouncement: { method: 'POST', path: '/Announcements/Acknowledge', body: 'json' },
});

const E = announcementsEndpoints;

/** Announcements the caller still has to close, oldest first. `GET /Announcements/GetActive`. */
export const getActiveAnnouncements = (ctx: ApiContext, options?: RequestOptions): Promise<GetActiveAnnouncementsResult> => request<GetActiveAnnouncementsResult>(ctx, E.getActiveAnnouncements, {}, options);

/** The caller closed an announcement; safe to repeat and to send late. `POST /Announcements/Acknowledge`. */
export const acknowledgeAnnouncement = (ctx: ApiContext, body: AcknowledgeAnnouncementInput, options?: RequestOptions): Promise<AnnouncementActionResult> =>
  request<AnnouncementActionResult>(ctx, E.acknowledgeAnnouncement, { body }, options);
