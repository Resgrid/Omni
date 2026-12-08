import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import type { RecallFailureCode } from '@resgrid/data';
import { OutreachChannel, RECALL_LIMITS, RecallAnswer, RecallKind } from '@resgrid/models';

type BadgeAction = 'success' | 'info' | 'warning' | 'error' | 'muted';

export const recallKindKey = (kind: number): string => (kind === RecallKind.DeploymentPoll ? 'recall.kind.deployment_poll' : 'recall.kind.emergency');

const ANSWERS = {
  [RecallAnswer.Pending]: 'pending',
  [RecallAnswer.Coming]: 'coming',
  [RecallAnswer.Cant]: 'cant',
  [RecallAnswer.NoAnswer]: 'no_answer',
  [RecallAnswer.Bounced]: 'bounced',
} satisfies Readonly<Record<number, string>>;

const nameIn = (names: Readonly<Partial<Record<number, string>>>, value: number): string | undefined => names[value];

/** An answer in words; Coming reads "Available" on a deployment poll. */
export const recallAnswerKey = (answer: number, kind: number): string => {
  if (answer === RecallAnswer.Coming && kind === RecallKind.DeploymentPoll) return 'recall.answer.available';

  return `recall.answer.${nameIn(ANSWERS, answer) ?? 'pending'}`;
};

export const recallAnswerAction = (answer: number): BadgeAction => (answer === RecallAnswer.Coming ? 'success' : answer === RecallAnswer.Cant ? 'error' : answer === RecallAnswer.Pending ? 'warning' : 'muted');

const ERROR_KEYS: Readonly<Record<RecallFailureCode, string>> = {
  disabled: 'recall.error.disabled',
  not_allowed: 'recall.error.not_allowed',
  not_found: 'recall.error.not_found',
  invalid_message: 'recall.error.invalid_message',
  invalid_report_to: 'recall.error.invalid_report_to',
  invalid_group: 'recall.error.invalid_group',
  invalid_roles: 'recall.error.invalid_roles',
  invalid_needed: 'recall.error.invalid_needed',
  invalid_closes: 'recall.error.invalid_closes',
  no_recipients: 'recall.error.no_recipients',
  deployment_not_found: 'recall.error.deployment_not_found',
  deployment_closed: 'recall.error.deployment_closed',
  already_closed: 'recall.error.already_closed',
  invalid_eta: 'recall.error.invalid_eta',
  recall_closed: 'recall.error.recall_closed',
  invalid_request: 'recall.error.invalid_request',
  network: 'recall.error.network',
  unavailable: 'recall.error.disabled',
  unknown: 'recall.error.unknown',
};

/** A refusal in words (Core's snake_case code, no answer, recall off, or anything else). */
export const recallErrorKey = (code: RecallFailureCode | null | undefined): string => (code ? ERROR_KEYS[code] : ERROR_KEYS.unknown);

/** The channels a recall can add to push (always used): text, voice, email. */
export const RECALL_EXTRA_CHANNELS = [
  { bit: OutreachChannel.Sms, key: 'recall.channel.sms', id: 'sms' },
  { bit: OutreachChannel.Voice, key: 'recall.channel.voice', id: 'voice' },
  { bit: OutreachChannel.Email, key: 'recall.channel.email', id: 'email' },
] as const;

/** Push plus the chosen channels, as Core's flags. */
export const recallChannels = (chosen: { sms: boolean; voice: boolean; email: boolean }): number =>
  OutreachChannel.Push | (chosen.sms ? OutreachChannel.Sms : 0) | (chosen.voice ? OutreachChannel.Voice : 0) | (chosen.email ? OutreachChannel.Email : 0);

/** An ETA field: empty is no ETA (null); whole minutes from 0 to 720 are an ETA; anything else is invalid (undefined). */
export const parseEtaMinutes = (text: string): number | null | undefined => {
  const raw = text.trim();

  if (raw === '') return null;

  if (!/^\d{1,4}$/.test(raw)) return undefined;
  const minutes = Number(raw);

  return minutes <= RECALL_LIMITS.maxEtaMinutes ? minutes : undefined;
};

/** A "number needed" field: empty is none (null); 1 to 10,000 is a number; anything else is invalid (undefined). */
export const parseNeededCount = (text: string): number | null | undefined => {
  const raw = text.trim();

  if (raw === '') return null;

  if (!/^\d{1,5}$/.test(raw)) return undefined;
  const needed = Number(raw);

  return needed >= 1 && needed <= RECALL_LIMITS.maxNeeded ? needed : undefined;
};

const DATE_TIME: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };
const TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit', second: '2-digit' };

/** A moment in department time ("Mon, Dec 7, 12:00 PM"). */
export const formatRecallMoment = (value: string | null | undefined, zoneId: string | null | undefined, locale?: string): string => formatUtcInDepartmentTime(value, zoneId, DATE_TIME, locale);

/** The console's "updated" time, to the second (it refreshes every 10 seconds). */
export const formatRecallUpdated = (value: Date, zoneId: string | null | undefined, locale?: string): string => formatUtcInDepartmentTime(value.toISOString(), zoneId, TIME, locale);

/** How often an open console reads its headcount again while it is on screen. */
export const RECALL_CONSOLE_REFRESH_MS = 10_000;

const ANSWER_ORDER: readonly number[] = [RecallAnswer.Coming, RecallAnswer.Pending, RecallAnswer.Cant, RecallAnswer.NoAnswer, RecallAnswer.Bounced];

/** The console's answers: coming first (soonest ETA first, no ETA last), then waiting, can't, no answer and not reached; names within each. */
export const orderRecallResponses = <T extends { Answer: number; EtaMinutes?: number | null; Name?: string | null }>(responses: readonly T[]): T[] => {
  const rank = (answer: number) => {
    const index = ANSWER_ORDER.indexOf(answer);

    return index === -1 ? ANSWER_ORDER.length : index;
  };

  const eta = (value: number | null | undefined) => (value === null || value === undefined ? Number.MAX_SAFE_INTEGER : value);

  return [...responses].sort((a, b) => rank(a.Answer) - rank(b.Answer) || (a.Answer === RecallAnswer.Coming ? eta(a.EtaMinutes) - eta(b.EtaMinutes) : 0) || (a.Name ?? '').localeCompare(b.Name ?? ''));
};
