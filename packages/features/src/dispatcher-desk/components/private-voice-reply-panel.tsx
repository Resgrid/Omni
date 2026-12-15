import { useDispatcherDeskStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { HostedVoicePlaybackState, type HostedVoicePlaybackStatus, type HostedVoiceReplyPreview } from '@resgrid/models';
import { Button, ButtonText, HStack, Pressable, Text, Textarea, TextareaInput, VStack } from '@resgrid/ui';
import React, { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

const playbackLabels = {
  [HostedVoicePlaybackState.Preparing]: 'preparing',
  [HostedVoicePlaybackState.Requested]: 'requested',
  [HostedVoicePlaybackState.Playing]: 'playing',
  [HostedVoicePlaybackState.Completed]: 'completed',
  [HostedVoicePlaybackState.Failed]: 'failed',
  [HostedVoicePlaybackState.Cancelled]: 'cancelled',
  [HostedVoicePlaybackState.InterruptionUnconfirmed]: 'interruption_unconfirmed',
  [HostedVoicePlaybackState.Interrupted]: 'interrupted',
  [HostedVoicePlaybackState.Unconfirmed]: 'unconfirmed',
  [HostedVoicePlaybackState.ConnectionEnded]: 'connection_ended',
};

/** Playback states that can still change (Core's active set): the status is polled only while it is in one. */
const IN_PROGRESS = new Set<HostedVoicePlaybackState>([HostedVoicePlaybackState.Preparing, HostedVoicePlaybackState.Requested, HostedVoicePlaybackState.Playing, HostedVoicePlaybackState.InterruptionUnconfirmed]);

const PLAYBACK_POLL_MS = 2000;

/** After a reply is spoken or cancelled, how long the status is polled before the new playback shows up as in progress. */
const PLAYBACK_WATCH_MS = 30_000;

const isPlaybackInProgress = (playback: HostedVoicePlaybackStatus | null): boolean => (playback ? IN_PROGRESS.has(playback.State) : false);

export const PrivateVoiceReplyPanel = ({ itemId, version }: { itemId: string; version?: number }) => {
  const { t, i18n } = useTranslation();
  const [notice, setNotice] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<HostedVoiceReplyPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<'requested' | 'failed' | null>(null);
  const [playback, setPlayback] = useState<HostedVoicePlaybackStatus | null>(null);
  const playbackEpoch = useRef(0);
  const epoch = useRef(0);
  // The panel's lifetime (backgrounding, leaving or another item ends it): an action clears its own busy flag, so a notice read that
  // starts meanwhile (a desk update) never leaves it set, and an action from before backgrounding never clears it for a newer one.
  const lifecycle = useRef(0);
  // Until when the status is polled after a speak or cancel, before the new playback reads as in progress.
  const watchUntil = useRef(0);
  const pollPlayback = useRef<() => void>(() => undefined);

  // The status is read when the panel opens, comes back to the foreground or the item changes, and polled only while a reply plays
  // (or was just asked for): an idle panel sends nothing.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;

    const stopPolling = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };

    const refresh = () => {
      stopPolling();
      const generation = ++playbackEpoch.current;
      void useDispatcherDeskStore
        .getState()
        .voicePlayback(itemId)
        .catch(() => null)
        .then((next) => {
          if (playbackEpoch.current !== generation) return;
          setPlayback(next);

          if (AppState.currentState === 'active' && (isPlaybackInProgress(next) || Date.now() < watchUntil.current)) timer = setTimeout(refresh, PLAYBACK_POLL_MS);
        });
    };

    const invalidatePlayback = () => {
      stopPolling();
      playbackEpoch.current++;
    };

    pollPlayback.current = refresh;
    refresh();

    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
      else {
        invalidatePlayback();
        setPlayback(null);
      }
    });

    return () => {
      subscription.remove();
      invalidatePlayback();
      pollPlayback.current = () => undefined;
    };
  }, [itemId, version]);

  useEffect(() => {
    const endLifecycle = () => {
      lifecycle.current++;
    };

    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') endLifecycle();
    });

    return () => {
      subscription.remove();
      endLifecycle();
    };
  }, [itemId]);

  /** Polls the status for a while after a speak or cancel, until the playback it started reads as in progress (or finished). */
  const watchPlayback = () => {
    watchUntil.current = Date.now() + PLAYBACK_WATCH_MS;
    pollPlayback.current();
  };

  useEffect(() => {
    const refresh = async () => {
      const generation = ++epoch.current;

      const result = await useDispatcherDeskStore
        .getState()
        .voiceReplyNotice(itemId, i18n.language)
        .catch(() => null);

      if (epoch.current !== generation) return;
      setNotice(result);

      if (!result) {
        setPreview(null);
        setText('');
        setAcknowledged(false);
      }
    };

    const invalidateNotice = () => {
      epoch.current++;
    };

    void refresh();

    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refresh();
      } else {
        invalidateNotice();
        setNotice(null);
        setPreview(null);
        setText('');
        setAcknowledged(false);
        setOutcome(null);
        setBusy(false);
      }
    });

    return () => {
      invalidateNotice();
      subscription.remove();
    };
  }, [i18n.language, itemId, version]);

  const run = async (action: 'preview' | 'speak' | 'stop' | 'cancel') => {
    const generation = epoch.current;
    const life = lifecycle.current;
    const store = useDispatcherDeskStore.getState();
    setBusy(true);
    setOutcome(null);

    try {
      if (action === 'preview') {
        const next = await store.voiceReplyPreview(itemId, text, i18n.language);

        if (epoch.current === generation) setPreview(next);
      } else if (action === 'speak' && preview) {
        setPreview(null);
        const accepted = await store.voiceReplySpeak(itemId, preview.Id);

        if (epoch.current === generation && accepted) {
          setText('');
          setOutcome('requested');
        }

        if (accepted && life === lifecycle.current) watchPlayback();
      } else if (action === 'cancel' && playback) {
        const generation = ++playbackEpoch.current;
        const result = await store.voiceCancelPlayback(itemId, playback.Id);

        if (result && playbackEpoch.current === generation) setPlayback(result);

        // The cancel cut short any read in flight: follow the playback until the interruption is confirmed.
        if (life === lifecycle.current) watchPlayback();
      } else if (action === 'stop') {
        const stopped = await store.voiceReplyStop(itemId);

        if (epoch.current === generation && stopped) {
          setNotice(null);
          setPreview(null);
          setText('');
          setAcknowledged(false);
        }
      }
    } catch {
      if (epoch.current === generation) {
        setPreview(null);
        setOutcome('failed');
      }
    } finally {
      if (life === lifecycle.current) setBusy(false);
    }
  };

  if (!notice && !playback) return null;

  return (
    <VStack className="mb-3 rounded-lg border border-outline-200 p-3" space="sm" testID="desk-private-voice-reply">
      {notice ? (
        <>
          <Text>{notice}</Text>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: acknowledged }}
            onPress={() => {
              setAcknowledged((value) => !value);
              setPreview(null);
            }}
          >
            <Text>
              {acknowledged ? '✓ ' : '□ '}
              {t('dispatcher_desk.voice_reply.acknowledge')}
            </Text>
          </Pressable>
          <Textarea isDisabled={busy}>
            <TextareaInput
              value={text}
              accessibilityLabel={t('dispatcher_desk.voice_reply.input')}
              placeholder={t('dispatcher_desk.voice_reply.input')}
              maxLength={300}
              onChangeText={(value) => {
                setText(value);
                setPreview(null);
                setOutcome(null);
              }}
            />
          </Textarea>
          {preview ? <Text accessibilityLiveRegion="polite">{preview.Translation}</Text> : null}
          <HStack className="flex-wrap" space="sm">
            <Button variant="outline" isDisabled={busy || !acknowledged || !text.trim()} onPress={() => void run('preview')}>
              <ButtonText>{t('dispatcher_desk.voice_reply.preview')}</ButtonText>
            </Button>
            {preview ? (
              <Button isDisabled={busy || !acknowledged} onPress={() => void run('speak')}>
                <ButtonText>{t('dispatcher_desk.voice_reply.speak')}</ButtonText>
              </Button>
            ) : null}
            <Button variant="outline" isDisabled={busy} onPress={() => void run('stop')}>
              <ButtonText>{t('dispatcher_desk.hosted_sms.stop')}</ButtonText>
            </Button>
          </HStack>
        </>
      ) : null}
      {playback?.CanCancel ? (
        <Button variant="outline" isDisabled={busy} onPress={() => void run('cancel')}>
          <ButtonText>{t('dispatcher_desk.voice_reply.cancel')}</ButtonText>
        </Button>
      ) : null}
      {playback ? <Text accessibilityLiveRegion="polite">{t(`dispatcher_desk.voice_reply.${playbackLabels[playback.State]}`)}</Text> : null}
      {outcome && !playback ? <Text accessibilityLiveRegion="polite">{t(`dispatcher_desk.voice_reply.${outcome}`)}</Text> : null}
    </VStack>
  );
};
