import { useDispatcherDeskStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { type PrivateVoiceHandoffAction, type PrivateVoiceHandoffStatus } from '@resgrid/models';
import { Button, ButtonText, HStack, Text, VStack } from '@resgrid/ui';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

export const PrivateVoiceHandoffPanel = ({ itemId, version }: { itemId: string; version?: number }) => {
  const { t } = useTranslation();
  const [status, setStatus] = useState<PrivateVoiceHandoffStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<PrivateVoiceHandoffAction | null>(null);
  const request = useRef(0);

  const refresh = useCallback(async () => {
    const sequence = ++request.current;

    const data = await useDispatcherDeskStore
      .getState()
      .voiceHandoffStatus(itemId)
      .catch(() => null);

    if (request.current === sequence) setStatus(data);
  }, [itemId]);

  useEffect(() => {
    const invalidate = () => {
      request.current++;
    };

    void refresh();

    return invalidate;
  }, [refresh, version]);

  useEffect(() => {
    if (!status?.Invited && status?.RecordingStatus !== 'starting' && status?.RecordingStatus !== 'stopping') return;

    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void refresh();
    }, 3000);

    return () => clearInterval(timer);
  }, [refresh, status?.Invited, status?.RecordingStatus]);

  const change = async (action: PrivateVoiceHandoffAction) => {
    setBusy(true);
    setFailed(null);

    try {
      if (!(await useDispatcherDeskStore.getState().changeVoiceHandoff(itemId, action))) return;

      if (action === 'confirm') setStatus(null);
      await refresh();
      await useDispatcherDeskStore.getState().fetchItem(itemId, { bypassCache: true });
    } catch {
      setFailed(action);
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const recording = status?.RecordingStatus;
  const canStopRecording = recording === 'starting' || recording === 'recording';

  if (!status?.Available && !recording && !failed) return null;

  return (
    <VStack className="mb-3" space="xs" testID="desk-live-handoff">
      {status?.Invited && !status.CanConfirm ? <Text accessibilityLiveRegion="polite">{t('dispatcher_desk.handoff.waiting')}</Text> : null}
      {status?.CanConfirm ? <Text>{t('dispatcher_desk.handoff.verify')}</Text> : null}
      {recording ? <Text accessibilityLiveRegion="polite">{t(`dispatcher_desk.handoff.recording.${recording}`)}</Text> : null}
      <HStack className="flex-wrap" space="sm">
        {canStopRecording ? (
          <Button isDisabled={busy} variant="outline" onPress={() => void change('stopRecording')}>
            <ButtonText>{t('dispatcher_desk.handoff.recording.stop')}</ButtonText>
          </Button>
        ) : null}
        {status?.Available && !status.Invited ? (
          <Button isDisabled={busy} variant="outline" onPress={() => void change('invite')}>
            <ButtonText>{t('dispatcher_desk.handoff.invite')}</ButtonText>
          </Button>
        ) : null}
        {status?.CanConfirm ? (
          <Button isDisabled={busy} onPress={() => void change('confirm')}>
            <ButtonText>{t('dispatcher_desk.handoff.confirm')}</ButtonText>
          </Button>
        ) : null}
        {status?.Invited ? (
          <Button isDisabled={busy} variant="outline" onPress={() => void change('cancel')}>
            <ButtonText>{t('dispatcher_desk.handoff.cancel')}</ButtonText>
          </Button>
        ) : null}
      </HStack>
      {failed ? <Text accessibilityRole="alert">{t(failed === 'stopRecording' ? 'dispatcher_desk.handoff.recording.error' : 'dispatcher_desk.handoff.error')}</Text> : null}
    </VStack>
  );
};
