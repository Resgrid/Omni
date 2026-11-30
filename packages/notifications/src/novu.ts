/**
 * Novu inbox configuration (omni-plan §7.6; `@novu/react-native` 3.11 for every variant). The subscriber id and its
 * HMAC hash follow the variant's push subject (and, for a `user` subject, its push `Source`):
 *
 * | subscriber     | subscriber id                      | hash                                  | apps                |
 * |----------------|------------------------------------|---------------------------------------|---------------------|
 * | `user`         | `{code}_User_{userId}`             | rights `NovuSubscriberHash`           | Responder, BigBoard |
 * | `dispatchUser` | `{code}_Dispatch_User_{userId}`    | rights `NovuDispatchSubscriberHash`   | Dispatch            |
 * | `unit`         | `{code}_Unit_{unitId}`             | `Inbox/GetUnitSubscriberHash`         | Unit                |
 * | `icUser`       | `{code}_IC_User_{userId}`          | rights `NovuICSubscriberHash`         | IC                  |
 *
 * Novu refuses an inbox session without the hash once HMAC is enforced (BigBoard passed none — fixed here).
 */
import { DISPATCH_PUSH_SOURCE } from '@resgrid/api';

import type { NotificationsSession, PushSubjectKind } from './configure';
import { type NotificationTarget, type ParseEventCodeOptions, resolveNotificationTarget } from './event-codes';

/** The Novu fields of Core's `Config/GetConfig`. */
export interface NovuServerConfig {
  NovuApplicationId?: string | null;
  NovuBackendApiUrl?: string | null;
  NovuSocketUrl?: string | null;
}

/** What the always-mounted provider receives. `ready` gates every inbox UI (it must not fetch against placeholders). */
export interface NovuInboxConfig {
  ready: boolean;
  subscriberId: string;
  subscriberHash?: string;
  applicationIdentifier: string;
  apiUrl: string;
  socketUrl: string;
}

/** Placeholder credentials the provider mounts with until config, rights (and the unit hash) arrive (Responder's fix). */
export const NOVU_PLACEHOLDER_CONFIG: NovuInboxConfig = Object.freeze({ ready: false, subscriberId: '', applicationIdentifier: '', apiUrl: '', socketUrl: '' });

export interface NovuSubscriberInput {
  departmentCode?: string | null;
  userId?: string | null;
  unitId?: string | null;
}

/**
 * Whose Novu inbox the app opens: its push subject, except that the Dispatch app (a `user` subject registering with
 * Source `Dispatch`) has its own `dispatchUser` subscriber, apart from the Responder app's `user` one.
 */
export type NovuSubscriberKind = PushSubjectKind | 'dispatchUser';

/**
 * The inbox subscriber for the variant's push subject and `Source`. The Dispatch app reads its own subscriber once the
 * server has one: Core sends `NovuDispatchSubscriberHash` (null when it has no Novu secret) from the release that moves
 * Dispatch devices onto `{code}_Dispatch_User_{userId}`. A server that leaves the field out still files them, and every
 * Dispatch inbox item, on `{code}_User_{userId}`, so the inbox stays there until the field arrives.
 */
export const resolveNovuSubscriberKind = (subject: PushSubjectKind, source: string | null | undefined, rights: NotificationsSession['rights']): NovuSubscriberKind => {
  if (subject !== 'user' || source !== DISPATCH_PUSH_SOURCE) return subject;

  return rights?.NovuDispatchSubscriberHash === undefined ? 'user' : 'dispatchUser';
};

/** The Novu subscriber id for the subscriber kind, or null when the parts are missing (or the variant has none). */
export const buildNovuSubscriberId = (kind: NovuSubscriberKind, input: NovuSubscriberInput): string | null => {
  const code = input.departmentCode?.trim();

  if (!code) return null;

  if (kind === 'unit') {
    const unitId = input.unitId?.trim();

    return unitId ? `${code}_Unit_${unitId}` : null;
  }

  const userId = input.userId?.trim();

  if (!userId) return null;

  if (kind === 'user') return `${code}_User_${userId}`;

  if (kind === 'dispatchUser') return `${code}_Dispatch_User_${userId}`;

  if (kind === 'icUser') return `${code}_IC_User_${userId}`;

  return null;
};

const SUBSCRIBER_HASH_FIELDS = { user: 'NovuSubscriberHash', dispatchUser: 'NovuDispatchSubscriberHash', icUser: 'NovuICSubscriberHash' } as const;

/** The HMAC hash matching `buildNovuSubscriberId` for the subscriber kind. */
export const selectNovuSubscriberHash = (kind: NovuSubscriberKind, input: { rights?: NotificationsSession['rights']; unitSubscriberHash?: string | null }): string | undefined => {
  const value = kind === 'unit' ? input.unitSubscriberHash : kind === 'none' ? undefined : input.rights?.[SUBSCRIBER_HASH_FIELDS[kind]];

  return typeof value === 'string' && value.length > 0 ? value : undefined;
};

/**
 * Novu on web/Electron is on by default; a variant can turn it off (Dispatch/BigBoard skipped Novu on web for
 * rendering issues).
 */
export const isNovuInboxEnabled = (options: { isWeb: boolean; enableOnWeb?: boolean }): boolean => !options.isWeb || options.enableOnWeb !== false;

export interface ResolveNovuInboxConfigInput {
  subject: PushSubjectKind;
  /** The push `Source` a `user`-subject app registers with (manifest `capabilities.push.source`); Dispatch's picks its own inbox. */
  source?: string | null;
  session: NotificationsSession | null;
  unitId?: string | null;
  unitSubscriberHash?: string | null;
  /** Unit only: the hash lookup has an outcome (so the inbox opens once, with the hash). */
  unitHashSettled?: boolean;
  config: NovuServerConfig | null | undefined;
  isWeb?: boolean;
  enableOnWeb?: boolean;
}

/** Real credentials once everything is known, else the placeholders (never a half-built subscriber). */
export const resolveNovuInboxConfig = (input: ResolveNovuInboxConfigInput): NovuInboxConfig => {
  if (!isNovuInboxEnabled({ isWeb: input.isWeb === true, ...(input.enableOnWeb === undefined ? {} : { enableOnWeb: input.enableOnWeb }) })) {
    return NOVU_PLACEHOLDER_CONFIG;
  }

  const applicationIdentifier = input.config?.NovuApplicationId?.trim() ?? '';
  const apiUrl = input.config?.NovuBackendApiUrl?.trim() ?? '';
  const socketUrl = input.config?.NovuSocketUrl?.trim() ?? '';

  if (!applicationIdentifier || !apiUrl || !socketUrl || !input.session) {
    return NOVU_PLACEHOLDER_CONFIG;
  }

  const kind = resolveNovuSubscriberKind(input.subject, input.source, input.session.rights);
  const subscriberId = buildNovuSubscriberId(kind, { departmentCode: input.session.departmentCode, userId: input.session.userId, unitId: input.unitId ?? null });

  if (!subscriberId) {
    return NOVU_PLACEHOLDER_CONFIG;
  }

  if (kind === 'unit' && input.unitHashSettled !== true) {
    return NOVU_PLACEHOLDER_CONFIG;
  }

  const subscriberHash = selectNovuSubscriberHash(kind, { rights: input.session.rights ?? null, unitSubscriberHash: input.unitSubscriberHash ?? null });

  return { ready: true, subscriberId, ...(subscriberHash ? { subscriberHash } : {}), applicationIdentifier, apiUrl, socketUrl };
};

/** A Novu inbox item: only its `data` survives from the push (the Novu bridge copies the event code into it). */
export interface NovuInboxItemLike {
  data?: Record<string, unknown> | null;
}

/** Where an inbox item points (Unit's inbox reference, generalized to every code), or null. */
export const inboxItemTarget = (item: NovuInboxItemLike | null | undefined, options: ParseEventCodeOptions = {}): NotificationTarget | null => {
  const data = item?.data;

  if (!data || typeof data !== 'object') return null;

  return resolveNotificationTarget(data.eventCode ?? data.eventId, options);
};
