import { type ChatChannelEventKind, chatChannelEventSchema, parseChatEventPayload, useChatStore } from '@resgrid/data';
import { useRealtimeEvent } from '@resgrid/realtime';

import { useJoinedChatChannel } from './use-joined-chat-channel';

const useMessageEvent = (kind: ChatChannelEventKind, channelId: string, enabled: boolean): void => {
  useRealtimeEvent(
    kind,
    (payload) => {
      const event = chatChannelEventSchema.safeParse(payload);

      // The connection can still be in the group of a conversation left earlier: only the open one is kept live.
      if (event.success && event.data.ChatChannelId === channelId) useChatStore.getState().handleChannelEvent(kind, event.data);
    },
    enabled
  );
};

const loadMissedMessages = (channelId: string): void => {
  void useChatStore.getState().loadNewerMessages(channelId);
};

/**
 * Keeps an open conversation live: joins the channel's hub group (Core sends message events there only, and no push while
 * the channel is the member's active one), applies new, edited and deleted messages and reactions, and reads what a lost
 * connection missed. When Core takes away the member's access, refreshes the channel list and calls `onAccessRevoked`.
 */
export const useChatChannelRealtime = (channelId: string, asUnitId: number | null, enabled: boolean, onAccessRevoked: () => void): void => {
  useJoinedChatChannel(channelId, asUnitId, enabled, loadMissedMessages);

  useMessageEvent('chatMessageReceived', channelId, enabled);
  useMessageEvent('chatMessageEdited', channelId, enabled);
  useMessageEvent('chatMessageDeleted', channelId, enabled);
  useMessageEvent('chatReactionUpdated', channelId, enabled);

  useRealtimeEvent(
    'chatAccessRevoked',
    (payload) => {
      // Core names the channel `ChannelId` in this event, `ChatChannelId` in every other.
      if (parseChatEventPayload(payload)?.ChannelId !== channelId) return;
      void useChatStore.getState().handleChannelUpdated();
      onAccessRevoked();
    },
    enabled
  );
};
