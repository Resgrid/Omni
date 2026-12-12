import { useDispatcherDeskStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { type HostedLiveCaptionStatus } from '@resgrid/models';
import { useRealtimeEvent } from '@resgrid/realtime';
import { Button, ButtonText, HStack, Pressable, Text, VStack } from '@resgrid/ui';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

export const PrivateVoiceCaptionsPanel = ({ itemId, version }: { itemId: string; version?: number }) => {
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState<HostedLiveCaptionStatus | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(false);
  const [largeText, setLargeText] = useState(false);
  const [paused, setPaused] = useState(false);
  const [frozenCount, setFrozenCount] = useState<number | null>(null);
  const generation = useRef(0);
  const inFlight = useRef(false);
  const current = useRef<HostedLiveCaptionStatus | null>(null);

  const refresh = useCallback(async () => {
    if ((AppState.currentState && AppState.currentState !== 'active') || inFlight.current) return;

    inFlight.current = true;
    const sequence = generation.current;
    const previous = current.current;

    const data = await useDispatcherDeskStore
      .getState()
      .voiceCaptionStatus(itemId, i18n.language, previous?.SessionId, previous?.Revision ?? 0)
      .catch(() => null);

    if (generation.current !== sequence) return;

    inFlight.current = false;
    setRetry(!data);
    let next = data;

    if (data?.SessionId && data.SessionId === previous?.SessionId) {
      const lines = new Map(previous.Captions.map((line) => [line.Index, line]));

      for (const line of data.Captions) lines.set(line.Index, line);

      next = { ...data, Captions: Array.from(lines.values()) };
    }

    current.current = next;
    setStatus(next);
  }, [i18n.language, itemId]);

  useRealtimeEvent('dispatcherCaptionReady', () => void refresh(), status?.Active === true);

  const clear = useCallback(() => {
    generation.current++;
    inFlight.current = false;
    current.current = null;
    setStatus(null);
    setAcknowledged(false);
    setRetry(false);
    setPaused(false);
    setFrozenCount(null);
  }, []);

  useEffect(() => {
    void refresh();

    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
      else {
        clear();
        setFailed(false);
      }
    });

    return () => {
      clear();
      listener.remove();
    };
  }, [clear, refresh, version]);

  useEffect(() => {
    if (!status?.Active && !status?.HasMore && !retry) return;

    const timer = setInterval(() => void refresh(), status?.HasMore ? 250 : 1800);

    return () => clearInterval(timer);
  }, [refresh, retry, status?.Active, status?.HasMore]);

  useEffect(() => {
    if (!status?.RenderReceipt || AppState.currentState !== 'active') return;
    void useDispatcherDeskStore
      .getState()
      .voiceCaptionRendered(itemId, status.RenderReceipt)
      .catch(() => undefined);
  }, [itemId, status?.RenderReceipt]);

  const change = async (start: boolean) => {
    setBusy(true);
    setFailed(false);

    try {
      if (!start) {
        clear();
      }

      await useDispatcherDeskStore.getState().voiceCaptionChange(itemId, i18n.language, start);

      if (start) await refresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  if (!status?.Notice && !failed) return null;

  const allCaptions = status?.Captions ?? [];
  const visibleCaptions = paused && frozenCount !== null ? allCaptions.slice(0, frozenCount) : allCaptions;
  const bufferedCount = paused && frozenCount !== null ? Math.max(0, allCaptions.length - frozenCount) : 0;
  const captionSize = largeText ? 'lg' : 'md';

  const togglePause = () => {
    if (paused) {
      setPaused(false);
      setFrozenCount(null);
    } else {
      setPaused(true);
      setFrozenCount(allCaptions.length);
    }
  };

  return (
    <VStack className="mb-3 rounded-lg border border-outline-200 p-3" space="sm" testID="desk-private-voice-captions">
      {status?.Notice ? (
        <>
          <Text>{status.Notice}</Text>
          {!status.Active ? (
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: acknowledged }} onPress={() => setAcknowledged((value) => !value)}>
              <Text>
                {acknowledged ? '✓ ' : '□ '}
                {t('dispatcher_desk.voice_reply.acknowledge')}
              </Text>
            </Pressable>
          ) : null}
          <HStack space="sm" className="flex-wrap">
            <Button variant="outline" isDisabled={busy || (!status.Active && !acknowledged)} onPress={() => void change(!status.Active)}>
              <ButtonText>{t(status.Active ? 'dispatcher_desk.hosted_sms.stop' : 'dispatcher_desk.voice_captions.start')}</ButtonText>
            </Button>
            {status.Active || allCaptions.length > 0 ? (
              <>
                <Button size="sm" variant="outline" onPress={() => setLargeText((value) => !value)} testID="desk-captions-large-text">
                  <ButtonText>{t(largeText ? 'dispatcher_desk.voice_captions.standard_text' : 'dispatcher_desk.voice_captions.large_text')}</ButtonText>
                </Button>
                <Button size="sm" variant="outline" onPress={togglePause} testID="desk-captions-pause">
                  <ButtonText>{t(paused ? 'dispatcher_desk.voice_captions.resume_scroll' : 'dispatcher_desk.voice_captions.pause_scroll')}</ButtonText>
                </Button>
              </>
            ) : null}
          </HStack>
          {bufferedCount > 0 ? (
            <Button
              size="sm"
              action="primary"
              onPress={() => {
                setPaused(false);
                setFrozenCount(null);
              }}
              testID="desk-captions-jump-latest"
            >
              <ButtonText>{t('dispatcher_desk.voice_captions.jump_latest', { count: bufferedCount })}</ButtonText>
            </Button>
          ) : null}
          {status.Ended ? <Text>{t('dispatcher_desk.voice_captions.ended')}</Text> : null}
          {visibleCaptions.map((line) => (
            <VStack key={line.Index} space="xs">
              <Text size={captionSize}>{line.Original}</Text>
              {line.Translation ? <Text size={captionSize}>{line.Translation}</Text> : null}
            </VStack>
          ))}
          {!paused && status.Provisional ? (
            <VStack space="xs">
              <Text>{t('dispatcher_desk.voice_captions.provisional')}</Text>
              <Text size={captionSize}>{status.Provisional.Original}</Text>
            </VStack>
          ) : null}
        </>
      ) : null}
      {failed ? <Text accessibilityRole="alert">{t('dispatcher_desk.voice_captions.ended')}</Text> : null}
    </VStack>
  );
};
