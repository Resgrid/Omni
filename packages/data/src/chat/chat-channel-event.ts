import { type ChatMessageResultData, ChatParticipantType, type ChatReactionResultData } from '@resgrid/models';
import { z } from 'zod';

/** Chat hub events that change a channel's messages (`useChatStore.handleChannelEvent`). */
export type ChatChannelEventKind = 'chatMessageReceived' | 'chatMessageEdited' | 'chatMessageDeleted' | 'chatReactionUpdated';

const jsonText = z.string().transform((text, context) => {
  try {
    return JSON.parse(text);
  } catch {
    context.addIssue({ code: 'custom', message: 'not JSON' });

    return z.NEVER;
  }
});

const eventFields = z.object({
  ChatChannelId: z.string().min(1),
  ChatMessageId: z.string().nullish(),
  /** Edits: the new body and when it changed. */
  Body: z.string().nullish(),
  EditedOn: z.string().nullish(),
  /** Core cut the body, because the event was over 64 KB. */
  BodyTruncated: z.boolean().optional(),
  /** Reactions: one participant's change; `UnitId` is set when reacting as a unit. */
  Emoji: z.string().nullish(),
  UserId: z.string().nullish(),
  UnitId: z.number().nullish(),
  Added: z.boolean().optional(),
});

/** What the app reads from those events. Core sends them as a JSON string; an object is accepted too. */
export const chatChannelEventSchema = z.union([eventFields, jsonText.pipe(eventFields)]);

export type ChatChannelEvent = z.infer<typeof eventFields>;

/** Applies a `chatReactionUpdated` event: a participant has each emoji at most once on a message, a unit apart from its member. */
export const applyReactionEvent = (message: ChatMessageResultData, event: Pick<ChatChannelEvent, 'Emoji' | 'UserId' | 'UnitId' | 'Added'>): ChatMessageResultData => {
  const { Emoji: emoji, UserId: userId = null, UnitId: unitId = null } = event;

  if (!emoji) return message;
  const isSame = (reaction: ChatReactionResultData): boolean => reaction.Emoji === emoji && (reaction.UnitId ?? null) === unitId && (unitId !== null || reaction.UserId === userId);
  const others = message.Reactions.filter((reaction) => !isSame(reaction));

  if (event.Added !== true) return { ...message, Reactions: others };

  return { ...message, Reactions: [...others, { Emoji: emoji, ParticipantType: unitId !== null ? ChatParticipantType.Unit : ChatParticipantType.User, UserId: userId, UnitId: unitId }] };
};
