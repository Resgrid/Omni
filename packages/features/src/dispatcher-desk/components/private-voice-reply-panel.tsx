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

  useEffect(() => {
    const refresh = () => {
      const generation = ++playbackEpoch.current;
      void useDispatcherDeskStore
        .getState()
        .voicePlayback(itemId)
        .catch(() => null)
        .then((next) => {
          if (playbackEpoch.current === generation) setPlayback(next);
        });
    };

    const invalidatePlayback = () => {
      playbackEpoch.current++;
    };

    refresh();

    const timer = setInterval(() => {
      if (AppState.currentState === 'active') refresh();
    }, 2000);

    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
      else {
        invalidatePlayback();
        setPlayback(null);
      }
    });

    return () => {
      clearInterval(timer);
      subscription.remove();
      invalidatePlayback();
    };
  }, [itemId]);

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
      } else if (action === 'cancel' && playback) {
        const generation = ++playbackEpoch.current;
        const result = await store.voiceCancelPlayback(itemId, playback.Id);

        if (result && playbackEpoch.current === generation) setPlayback(result);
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
      setBusy(false);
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
