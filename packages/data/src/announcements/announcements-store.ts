import { acknowledgeAnnouncement, type ApiError, getActiveAnnouncements, isApiError } from '@resgrid/api';
import { parseUtcMs } from '@resgrid/core/utils/dates';
import type { ActiveAnnouncementResultData } from '@resgrid/models';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { unwrapList } from '../core/envelope';
import { defineDataHandler, submitWrite } from '../core/outbox';
import { dataPersistOptions, registerPersistedStore } from '../core/persist';
import { registerDataStoreReset } from '../core/reset';
import { dataNow, getDataApiContext } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type SliceMeta, type SliceRunner } from '../core/slices';

type AnnouncementsSlice = 'active';

export const ANNOUNCEMENT_ACKNOWLEDGE_EVENT = 'announcements.acknowledge';

/** A closed announcement in the outbox: which revision the member saw and when they closed it on the device. */
export interface AnnouncementAcknowledgePayload {
  announcementId: string;
  revision: number;
  closedOnDevice: string;
}

interface AnnouncementsData extends SliceMeta<AnnouncementsSlice> {
  /** What the server last said the member still has to close, oldest first. */
  announcements: ActiveAnnouncementResultData[];
  /** The newest revision closed on this device, by announcement: hidden here at once, whatever the server knows yet. */
  closed: Record<string, number>;
}

export interface AnnouncementsState extends AnnouncementsData {
  fetchActive: () => Promise<void>;
  /**
   * Hides an announcement on this device. `acknowledge` also tells the server the member closed it (through the outbox, so it
   * works offline); without it nobody is recorded as having read it (a wall display that moved on by itself).
   */
  close: (announcement: Pick<ActiveAnnouncementResultData, 'AnnouncementId' | 'Revision'>, options: { acknowledge: boolean }) => Promise<void>;
}

const initialData = (): AnnouncementsData => ({ ...emptySliceMeta<AnnouncementsSlice>(), announcements: [], closed: {} });

/** The announcement to show now: the oldest one inside its time window that was not closed on this device in this revision. */
export function selectCurrentAnnouncement(state: Pick<AnnouncementsData, 'announcements' | 'closed'>, now: number): ActiveAnnouncementResultData | null {
  return (
    state.announcements.find((item) => {
      const endsAt = parseUtcMs(item.EndsOn);

      return (state.closed[item.AnnouncementId] ?? 0) < item.Revision && (endsAt === null || endsAt > now);
    }) ?? null
  );
}

const hasStatus = (error: unknown, ...statuses: number[]): error is ApiError => isApiError(error) && error.kind === 'http' && error.status !== undefined && statuses.includes(error.status);

let runner: SliceRunner<AnnouncementsSlice, AnnouncementsState>;

/**
 * Department announcements the member has not closed. Persisted, so one that was loaded still shows on a cold start without a
 * connection, and one that was closed never comes back while its acknowledgement waits to be sent.
 */
export const useAnnouncementsStore = create<AnnouncementsState>()(
  persist(
    (set) => {
      runner = createSliceRunner<AnnouncementsSlice, AnnouncementsState>('announcements', set);

      return {
        ...initialData(),
        fetchActive: async () => {
          await runner.run(
            'active',
            async () => {
              try {
                return unwrapList(await getActiveAnnouncements(getDataApiContext()));
              } catch (error) {
                // A server older than this feature has no announcements.
                if (hasStatus(error, 404)) return [];
                throw error;
              }
            },
            (announcements, state) => {
              // Once the server stops listing one it is acknowledged, ended or withdrawn: nothing left to remember here.
              const listed = new Set(announcements.map((item) => item.AnnouncementId));

              return { announcements, closed: Object.fromEntries(Object.entries(state.closed).filter(([id]) => listed.has(id))) };
            },
            { silent: true, trailing: true }
          );
        },
        close: async ({ AnnouncementId, Revision }, { acknowledge }) => {
          set((state) => ({ closed: { ...state.closed, [AnnouncementId]: Math.max(state.closed[AnnouncementId] ?? 0, Revision) } }));

          if (!acknowledge) return;

          await submitWrite<AnnouncementAcknowledgePayload>({
            type: ANNOUNCEMENT_ACKNOWLEDGE_EVENT,
            payload: { announcementId: AnnouncementId, revision: Revision, closedOnDevice: new Date(dataNow()).toISOString() },
            orderKey: `announcement:${AnnouncementId}`,
          });
        },
      };
    },
    dataPersistOptions<AnnouncementsState, Pick<AnnouncementsData, 'announcements' | 'closed' | 'fetchedAt'>>({
      name: 'omni-announcements-storage',
      partialize: (state) => ({ announcements: state.announcements, closed: state.closed, fetchedAt: state.fetchedAt }),
    })
  )
);

registerPersistedStore('omni-announcements-storage', useAnnouncementsStore);

registerDataStoreReset<AnnouncementsState>('announcements', useAnnouncementsStore, initialData, () => runner.invalidate());

/**
 * Tells Core the member closed an announcement. Core accepts it late and more than once. There is nothing a member could
 * correct here, so it never lands in Pending sync as a refused change: a refusal (the announcement or the endpoint is gone)
 * ends it, and a server in trouble is tried again for as long as it takes.
 */
export const announcementAcknowledgeHandler = defineDataHandler<AnnouncementAcknowledgePayload, void>({
  type: ANNOUNCEMENT_ACKNOWLEDGE_EVENT,
  maxAttempts: Number.MAX_SAFE_INTEGER,
  send: async (event) => {
    try {
      await acknowledgeAnnouncement(getDataApiContext(), {
        AnnouncementId: Number(event.payload.announcementId),
        Revision: event.payload.revision,
        AcknowledgedOn: event.payload.closedOnDevice,
      });
    } catch (error) {
      if (!hasStatus(error, 400, 403, 404)) throw error;
    }
  },
});
