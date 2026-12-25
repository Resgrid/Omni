import { getChatChannels, getChatMessages, getChatMessagesAfter, sendChatMessage } from '@resgrid/api';
import type { ChatMessageResultData } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, type DataTestRuntime, httpError, networkError, ok, persisted } from '../../__tests__/helpers';
import { setDataStorage } from '../../core/persist';
import { applyReactionEvent, chatChannelEventSchema } from '../chat-channel-event';
import { CHAT_MESSAGE_SEND_EVENT, PENDING_SEQ_BASE, upsertChatMessage, useChatStore } from '../chat-store';

jest.mock('@resgrid/api', () => ({
  ...jest.requireActual('@resgrid/api'),
  getChatChannels: jest.fn(),
  getChatMessages: jest.fn(),
  getChatMessagesAfter: jest.fn(),
  sendChatMessage: jest.fn(),
}));

const message = (id: string, seq: number, overrides: Partial<ChatMessageResultData> = {}): ChatMessageResultData =>
  ({ ChatMessageId: id, ChatChannelId: 'ch-1', MessageSeq: seq, SentOn: '2026-10-31T12:00:00Z', Body: id, Reactions: [], Attachments: [], ...overrides }) as ChatMessageResultData;

let runtime: DataTestRuntime;

beforeEach(async () => {
  runtime = await createDataTestRuntime({ variant: 'ic' });
  await defaultResetRegistry.getStoreResets().get('data.chat')?.('logout');
});

describe('chat store (IC + Dispatch call filter)', () => {
  it('uses one getChannels signature (unit, archived, call)', async () => {
    jest.mocked(getChatChannels).mockResolvedValue(
      ok([
        { ChatChannelId: 'ch-1', CallId: 7 },
        { ChatChannelId: 'ch-2', CallId: 8 },
      ]) as never
    );
    await useChatStore.getState().fetchChannels({ activeUnitId: 10 });
    expect(getChatChannels).toHaveBeenLastCalledWith(expect.anything(), { activeUnitId: 10, includeArchived: undefined });
    await useChatStore.getState().loadIncidentChannels('7');
    expect(getChatChannels).toHaveBeenLastCalledWith(expect.anything(), { includeArchived: true, callId: 7 });
    expect(useChatStore.getState().incidentChannelsByCallId['7'].map((c) => c.ChatChannelId)).toEqual(['ch-1']);
    expect(useChatStore.getState().incidentChannelsStatusByCallId['7']).toBe('loaded');
  });

  it('marks an incident channel request as failed (retryable) rather than "no channel"', async () => {
    jest.mocked(getChatChannels).mockRejectedValue(networkError());
    await useChatStore.getState().loadIncidentChannels('7');
    expect(useChatStore.getState().incidentChannelsStatusByCallId['7']).toBe('failed');
  });

  it('upserts by ChatMessageId or ClientMessageId and keeps existing collections', () => {
    const optimistic = message('local', PENDING_SEQ_BASE + 1, { ClientMessageId: 'c1', Reactions: [{ Emoji: 'x' }] as never });
    const merged = upsertChatMessage([message('a', 1), optimistic], { ...message('srv', 2, { ClientMessageId: 'c1' }), Reactions: undefined as never });
    expect(merged.map((m) => m.ChatMessageId)).toEqual(['a', 'srv']);
    expect(merged[1].Reactions).toHaveLength(1);
  });

  it('applies edits, deletions and reactions from the chat hub to loaded messages, and fetches new ones', () => {
    const { loadInitialMessages: readPage, loadNewerMessages: readNewer } = useChatStore.getState();
    const loadNewerMessages = jest.fn(async () => undefined);
    const loadInitialMessages = jest.fn(async () => undefined);

    useChatStore.setState({ loadNewerMessages, loadInitialMessages, messagesByChannel: { 'ch-1': [message('a', 1, { SenderDisplayName: 'Sam' }), message('b', 2)] } });
    const { handleChannelEvent } = useChatStore.getState();

    const event = (fields: Partial<ChatMessageResultData> & { BodyTruncated?: boolean; Emoji?: string; UserId?: string; Added?: boolean }) =>
      chatChannelEventSchema.parse(JSON.stringify({ ChatChannelId: 'ch-1', ...fields }));

    const bodies = () => useChatStore.getState().messagesByChannel['ch-1'].map((m) => [m.ChatMessageId, m.Body]);

    expect(chatChannelEventSchema.safeParse('not json').success).toBe(false);
    expect(chatChannelEventSchema.safeParse(JSON.stringify({ ChatMessageId: 'x', Body: 'no channel' })).success).toBe(false);
    handleChannelEvent('chatMessageReceived', event(message('c', 3)));
    expect(loadNewerMessages).toHaveBeenCalledWith('ch-1');

    // An edit of a message this device never loaded comes with that message's page.
    handleChannelEvent('chatMessageEdited', event(message('unknown', 7, { Body: 'edited' })));
    handleChannelEvent('chatMessageEdited', event({ ChatMessageId: 'a', Body: 'edited a', EditedOn: '2026-11-01T10:00:00Z' }));
    expect(bodies()).toEqual([
      ['a', 'edited a'],
      ['b', 'b'],
    ]);
    expect(useChatStore.getState().messagesByChannel['ch-1'][0]).toMatchObject({ SenderDisplayName: 'Sam', EditedOn: '2026-11-01T10:00:00Z' });

    // A body the hub cut is never shown: the message is read again.
    handleChannelEvent('chatMessageEdited', event({ ChatMessageId: 'a', Body: 'cut', BodyTruncated: true }));
    expect(bodies()[0]).toEqual(['a', 'edited a']);
    expect(loadInitialMessages).toHaveBeenCalledWith('ch-1', { bypassCache: true });

    handleChannelEvent('chatReactionUpdated', event({ ChatMessageId: 'b', Emoji: '👍', UserId: 'u1', Added: true }));
    expect(useChatStore.getState().messagesByChannel['ch-1'][1].Reactions).toEqual([{ Emoji: '👍', ParticipantType: 0, UserId: 'u1', UnitId: null }]);

    handleChannelEvent('chatMessageDeleted', event({ ChatMessageId: 'a', MessageSeq: 1 }));
    expect(bodies()).toEqual([['b', 'b']]);
    useChatStore.setState({ loadInitialMessages: readPage, loadNewerMessages: readNewer });
  });

  it('keeps one reaction per participant, a unit apart from its member', () => {
    const base = message('a', 1, { Reactions: [{ Emoji: '👍', ParticipantType: 0, UserId: 'u1', UnitId: null }] });
    const both = applyReactionEvent(base, { Emoji: '👍', UserId: 'u1', UnitId: 4, Added: true });

    expect(both.Reactions).toEqual([
      { Emoji: '👍', ParticipantType: 0, UserId: 'u1', UnitId: null },
      { Emoji: '👍', ParticipantType: 1, UserId: 'u1', UnitId: 4 },
    ]);
    expect(applyReactionEvent(both, { Emoji: '👍', UserId: 'u1', UnitId: 4, Added: true }).Reactions).toHaveLength(2);
    expect(applyReactionEvent(both, { Emoji: '👍', UserId: 'u1', UnitId: null, Added: false }).Reactions).toEqual([{ Emoji: '👍', ParticipantType: 1, UserId: 'u1', UnitId: 4 }]);
    expect(applyReactionEvent(base, { Added: true })).toBe(base);
  });

  it('composes offline: optimistic pending message, delivered on reconnect with ClientMessageId = outbox id', async () => {
    runtime.connectivity.setOnline(false);
    const result = await useChatStore.getState().sendMessage({ channelId: 'ch-1', body: 'Staging at north lot' });
    const pending = useChatStore.getState().messagesByChannel['ch-1'][0];
    expect(pending).toMatchObject({ ClientMessageId: result.id, _localStatus: 'pending', Body: 'Staging at north lot', SenderDisplayName: 'Alex Crew' });

    jest.mocked(sendChatMessage).mockResolvedValue(ok(message('srv-1', 42, { ClientMessageId: result.id, Body: 'Staging at north lot' })) as never);
    runtime.connectivity.setOnline(true);
    await runtime.outbox.drain();
    expect(sendChatMessage).toHaveBeenCalledWith(expect.anything(), { channelId: 'ch-1' }, expect.objectContaining({ ClientMessageId: result.id, Body: 'Staging at north lot', MessageType: 0, Priority: 0 }));
    const list = useChatStore.getState().messagesByChannel['ch-1'];
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ ChatMessageId: 'srv-1', MessageSeq: 42, _localStatus: 'sent' });
  });

  it('a refused send is marked failed; a reload keeps unconfirmed sends on top of the page', async () => {
    jest.mocked(sendChatMessage).mockRejectedValue(httpError(403));
    const result = await useChatStore.getState().sendMessage({ channelId: 'ch-1', body: 'x' });
    expect(result.outcome).toBe('rejected');
    jest.mocked(getChatMessages).mockResolvedValue(ok([message('a', 1)]) as never);
    await useChatStore.getState().loadInitialMessages('ch-1');
    const list = useChatStore.getState().messagesByChannel['ch-1'];
    expect(list.map((m) => m._localStatus ?? 'server')).toEqual(['server', 'failed']);
  });

  describe('history and realtime refreshes', () => {
    // SAFETY: the chat endpoints resolve to this v4 envelope; the store reads only its Data list.
    const page = (messages: ChatMessageResultData[]) => ok(messages) as never;

    /** A getChatMessages answer that waits until `release` is called. */
    const heldPage = (messages: ChatMessageResultData[]) => {
      let release: () => void = () => undefined;

      jest.mocked(getChatMessages).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = () => resolve(page(messages));
          })
      );

      return { release: () => release() };
    };

    beforeEach(() => {
      jest.mocked(getChatMessages).mockReset();
      jest.mocked(getChatMessagesAfter).mockReset();
    });

    it('keeps an older page that lands while a new message is being fetched', async () => {
      useChatStore.setState({ messagesByChannel: { 'ch-1': [message('m50', 50), message('m51', 51)] }, hasMoreByChannel: { 'ch-1': true } });
      const olderPage = heldPage([message('m49', 49)]);

      jest.mocked(getChatMessagesAfter).mockResolvedValueOnce(page([message('m52', 52)]));

      const older = useChatStore.getState().loadOlderMessages('ch-1');

      await useChatStore.getState().loadNewerMessages('ch-1');
      olderPage.release();
      await older;

      expect(useChatStore.getState().messagesByChannel['ch-1'].map((m) => m.MessageSeq)).toEqual([49, 50, 51, 52]);
    });

    it('a message arriving while the first page loads fetches the page again once that one lands', async () => {
      const firstPage = heldPage([message('m1', 1)]);

      jest.mocked(getChatMessages).mockResolvedValueOnce(page([message('m1', 1), message('m2', 2)]));

      const first = useChatStore.getState().loadInitialMessages('ch-1');
      // Nothing confirmed is cached yet, so the realtime refresh falls back to the first page.
      const refresh = useChatStore.getState().loadNewerMessages('ch-1');

      firstPage.release();
      await Promise.all([first, refresh]);

      expect(getChatMessages).toHaveBeenCalledTimes(2);
      expect(useChatStore.getState().messagesByChannel['ch-1'].map((m) => m.MessageSeq)).toEqual([1, 2]);
    });
  });

  it('imports the legacy chat-outbox-storage queue into the durable outbox, keeping each ClientMessageId', async () => {
    runtime.connectivity.setOnline(false);
    runtime.kv.set('chat-outbox-storage', JSON.stringify({ state: { outbox: [{ ClientMessageId: 'legacy-1', ChannelId: 'ch-9', Body: 'old', MessageType: 0, Priority: 1, CreatedAt: 5 }] }, version: 0 }));
    await setDataStorage(runtime.kv);
    expect(useChatStore.getState().outbox).toHaveLength(1);
    expect(await useChatStore.getState().importLegacyOutbox()).toBe(1);
    const [row] = await runtime.rows();
    expect(row).toMatchObject({ id: 'legacy-1', type: CHAT_MESSAGE_SEND_EVENT, createdAt: 5 });
    expect(useChatStore.getState().outbox).toEqual([]);
    expect(persisted(runtime.kv, 'chat-outbox-storage')?.state.outbox).toEqual([]);
  });
});
