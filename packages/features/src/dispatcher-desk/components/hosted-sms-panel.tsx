import { useDispatcherDeskStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import {
  type DispatcherConversationMessageData,
  type DispatcherIntakeThreadData,
  type HostedSmsLanguageState,
  HostedSmsLanguageStatus,
  type HostedSmsOperatorReview,
  type HostedSmsReplyPreview,
  HostedSmsReplyStatus,
  type HostedSmsTranslation,
} from '@resgrid/models';
import { Button, ButtonText, HStack, Pressable, Text, Textarea, TextareaInput, VStack } from '@resgrid/ui';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { IntakeThread } from './intake-thread';

interface Props {
  itemId: string;
  thread: DispatcherIntakeThreadData;
  notes: DispatcherConversationMessageData[];
}

export const HostedSmsPanel: React.FC<Props> = ({ itemId, thread, notes }) => {
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState<HostedSmsLanguageState | null>(null);
  const [review, setReview] = useState<HostedSmsOperatorReview | null>(null);
  const [keys, setKeys] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [translation, setTranslation] = useState<HostedSmsTranslation | null>(null);
  const [safeToTranslate, setSafeToTranslate] = useState(false);
  const [reply, setReply] = useState('');
  const [replyPreview, setReplyPreview] = useState<HostedSmsReplyPreview | null>(null);
  const [sentId, setSentId] = useState<string | null>(null);
  const [replyStatus, setReplyStatus] = useState<HostedSmsReplyStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const lifecycle = useRef(0);
  const withdrawing = useRef(false);
  const reads = useRef(0);
  const latestStatus = useRef<HostedSmsLanguageState | null>(null);

  const setLatestStatus = useCallback((next: HostedSmsLanguageState | null) => {
    if (next?.Status !== HostedSmsLanguageStatus.Consented || next.ReporterLanguage !== latestStatus.current?.ReporterLanguage) {
      setTranslation(null);
      setSelected(null);
      setReplyPreview(null);
      setReply('');
      setSafeToTranslate(false);
    }

    latestStatus.current = next;
    setStatus(next);
  }, []);

  const refresh = useCallback(async () => {
    if (withdrawing.current) return;
    const request = ++reads.current;

    const next = await useDispatcherDeskStore
      .getState()
      .hostedSmsStatus(itemId)
      .catch(() => null);

    if (request === reads.current) setLatestStatus(next);
  }, [itemId, setLatestStatus]);

  const latestMessage = thread.Messages?.at(-1)?.MessageId;
  useEffect(() => {
    void refresh();
  }, [refresh, latestMessage]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void refresh();
    }, 15000);

    const invalidateReads = () => {
      lifecycle.current++;
      reads.current++;
    };

    const subscription = AppState.addEventListener('change', (appState) => {
      if (appState === 'active') {
        void refresh();
      } else {
        invalidateReads();
        setLatestStatus(null);
        setReview(null);
        setBusy(false);
      }
    });

    return () => {
      clearInterval(timer);
      subscription.remove();
      invalidateReads();
    };
  }, [refresh, setLatestStatus]);

  useEffect(() => {
    if (!sentId || replyStatus === HostedSmsReplyStatus.Delivered || replyStatus === HostedSmsReplyStatus.DeliveryFailed || replyStatus === HostedSmsReplyStatus.Refused) return;

    const refreshReply = () => {
      if (AppState.currentState !== 'active') return;
      const generation = lifecycle.current;
      void useDispatcherDeskStore
        .getState()
        .hostedSmsReplyStatus(itemId, sentId)
        .catch(() => null)
        .then((result) => {
          if (generation === lifecycle.current && result) setReplyStatus(result.Status);
        });
    };

    const timer = setInterval(refreshReply, 5000);
    const timeout = setTimeout(() => clearInterval(timer), 120000);

    return () => {
      clearTimeout(timeout);
      clearInterval(timer);
    };
  }, [itemId, replyStatus, sentId]);

  const operate = async (run: () => Promise<boolean>) => {
    const generation = lifecycle.current;
    setBusy(true);
    setFailed(false);

    try {
      const ok = await run();

      if (generation === lifecycle.current) setFailed(!ok);
    } catch {
      if (generation === lifecycle.current) setFailed(true);
    } finally {
      if (generation === lifecycle.current) {
        setBusy(false);
        void refresh();
      }
    }
  };

  const current = status?.Status ?? HostedSmsLanguageStatus.Unavailable;
  const store = () => useDispatcherDeskStore.getState();

  const change = (action: 'request' | 'original') => {
    if (action === 'request') return operate(() => store().hostedSmsChange(itemId, action));

    withdrawing.current = true;
    lifecycle.current++;
    reads.current++;
    setLatestStatus({ Status: HostedSmsLanguageStatus.OriginalOnly, ReporterLanguage: null });

    return operate(async () => {
      try {
        return await store().hostedSmsChange(itemId, action);
      } finally {
        withdrawing.current = false;
      }
    });
  };

  const onTranslate = (id: string) => {
    if (!busy) setSelected(id);
  };

  const onConfirmTranslate = (id: string) =>
    operate(async () => {
      const generation = lifecycle.current;
      const target = status?.ReporterLanguage === 'es' ? 'en' : 'es';
      const result = await store().hostedSmsTranslate(itemId, id, target);

      if (generation === lifecycle.current && latestStatus.current?.Status === HostedSmsLanguageStatus.Consented) {
        setTranslation(result);
        setSelected(null);
      }

      return result != null;
    });

  const previewReply = () =>
    operate(async () => {
      const generation = lifecycle.current;
      const next = await store().hostedSmsReplyPreview(itemId, reply);

      if (generation === lifecycle.current && latestStatus.current?.Status === HostedSmsLanguageStatus.Consented) setReplyPreview(next);

      return next != null;
    });

  const sendReply = (approved: HostedSmsReplyPreview) =>
    operate(async () => {
      const generation = lifecycle.current;
      setSentId(approved.Id);
      setReplyStatus(HostedSmsReplyStatus.Unconfirmed);
      const result = await store().hostedSmsReplySend(itemId, approved.Id);

      if (generation === lifecycle.current) {
        setReplyStatus(result?.Status ?? HostedSmsReplyStatus.Unconfirmed);

        if (result?.Status === HostedSmsReplyStatus.CarrierAccepted || result?.Status === HostedSmsReplyStatus.Delivered) setReply('');

        if (result?.Status !== HostedSmsReplyStatus.Pending) setReplyPreview(null);
      }

      return result != null;
    });

  const replyStatusLabel = replyStatus == null ? null : ['reply_pending', 'reply_accepted', 'reply_refused', 'reply_unconfirmed', 'reply_delivered', 'reply_delivery_failed'][replyStatus];

  return (
    <>
      {current !== HostedSmsLanguageStatus.Unavailable || failed ? (
        <VStack space="sm" className="mb-3 rounded-lg border border-outline-200 bg-background-50 px-3 py-2" testID="desk-hosted-sms">
          {current === HostedSmsLanguageStatus.OperatorReview && !review ? (
            <Button
              variant="outline"
              isDisabled={busy}
              onPress={() =>
                void operate(async () => {
                  const generation = lifecycle.current;
                  const notice = await store().hostedSmsReview(itemId, i18n.language);

                  if (generation === lifecycle.current) {
                    setReview(notice);
                    setKeys([]);
                  }

                  return notice != null;
                })
              }
            >
              <ButtonText>{t('dispatcher_desk.hosted_sms.review')}</ButtonText>
            </Button>
          ) : null}
          {review && current === HostedSmsLanguageStatus.OperatorReview ? (
            <>
              <Text>{review.Notice.Text}</Text>
              {review.Notice.Acknowledgments.map((ack) => (
                <Pressable
                  key={ack.Key}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: keys.includes(ack.Key) }}
                  className="min-h-[44px] rounded border border-outline-200 p-2"
                  onPress={() => setKeys((currentKeys) => (currentKeys.includes(ack.Key) ? currentKeys.filter((key) => key !== ack.Key) : [...currentKeys, ack.Key]))}
                >
                  <Text>
                    {keys.includes(ack.Key) ? '✓ ' : '□ '}
                    {ack.Text}
                  </Text>
                </Pressable>
              ))}
              <Button
                isDisabled={busy || keys.length !== review.Notice.Acknowledgments.length}
                onPress={() =>
                  void operate(async () => {
                    const generation = lifecycle.current;
                    const ok = await store().hostedSmsChange(itemId, 'acknowledge', { Challenge: review.Challenge, Keys: keys });

                    if (ok && generation === lifecycle.current) setReview(null);

                    return ok;
                  })
                }
              >
                <ButtonText>{t('dispatcher_desk.hosted_sms.acknowledge')}</ButtonText>
              </Button>
            </>
          ) : null}
          <HStack space="sm" className="flex-wrap items-center">
            {current === HostedSmsLanguageStatus.ReporterNoticeRequired ? (
              <Button variant="outline" isDisabled={busy} onPress={() => void change('request')}>
                <ButtonText>{t('dispatcher_desk.hosted_sms.ask')}</ButtonText>
              </Button>
            ) : null}
            {current === HostedSmsLanguageStatus.AwaitingReporter ? <Text>{t('dispatcher_desk.hosted_sms.waiting')}</Text> : null}
            {current === HostedSmsLanguageStatus.Consented ? <Text>{t('dispatcher_desk.hosted_sms.ready')}</Text> : null}
            {current === HostedSmsLanguageStatus.OriginalOnly ? <Text>{t('dispatcher_desk.hosted_sms.original')}</Text> : null}
            {current > HostedSmsLanguageStatus.Unavailable && current !== HostedSmsLanguageStatus.OriginalOnly ? (
              <Button variant="outline" isDisabled={busy} onPress={() => void change('original')}>
                <ButtonText>{t('dispatcher_desk.hosted_sms.stop')}</ButtonText>
              </Button>
            ) : null}
          </HStack>
          {current === HostedSmsLanguageStatus.Consented ? (
            <>
              <Textarea isDisabled={busy}>
                <TextareaInput
                  accessibilityLabel={t('dispatcher_desk.hosted_sms.reply_input')}
                  placeholder={t('dispatcher_desk.hosted_sms.reply_input')}
                  value={reply}
                  maxLength={1600}
                  onChangeText={(text) => {
                    setReply(text);
                    setReplyPreview(null);
                    setReplyStatus(null);
                    setSentId(null);
                  }}
                />
              </Textarea>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: safeToTranslate }}
                onPress={() => {
                  setSafeToTranslate((checked) => !checked);
                  setReplyPreview(null);
                }}
              >
                <Text>
                  {safeToTranslate ? '✓ ' : '□ '}
                  {t('dispatcher_desk.voice_reply.acknowledge')}
                </Text>
              </Pressable>
              {replyPreview ? (
                <>
                  <Text>{t('dispatcher_desk.hosted_sms.reply_wire', { language: replyPreview.To })}</Text>
                  {replyPreview.Recipient ? (
                    <Text size="xs" className="text-typography-600" testID="hosted-sms-reply-recipient">
                      {t('dispatcher_desk.hosted_sms.reply_recipient', {
                        recipient: replyPreview.Recipient,
                        channel: replyPreview.Channel ?? 'sms',
                      })}
                    </Text>
                  ) : null}
                  {replyPreview.EstimatedSegments != null || replyPreview.Encoding ? (
                    <Text size="xs" className="text-typography-600" testID="hosted-sms-reply-meta">
                      {t('dispatcher_desk.hosted_sms.reply_meta', {
                        segments: replyPreview.EstimatedSegments ?? 1,
                        encoding: replyPreview.Encoding ?? 'GSM-7',
                      })}
                    </Text>
                  ) : null}
                  {replyPreview.ConflictWarnings && replyPreview.ConflictWarnings.length > 0 ? (
                    <VStack space="xs" className="rounded-lg border border-warning-300 bg-background-warning px-3 py-2" testID="hosted-sms-conflict-warnings">
                      <Text size="xs" accessibilityRole="alert" className="font-semibold text-warning-800">
                        {t('dispatcher_desk.hosted_sms.reply_warnings')}
                      </Text>
                      {replyPreview.ConflictWarnings.map((warning, idx) => (
                        <Text key={`${idx}-${warning}`} size="xs" className="text-warning-800">
                          {warning}
                        </Text>
                      ))}
                    </VStack>
                  ) : null}
                  <Text selectable>{replyPreview.SmsText}</Text>
                  <Button isDisabled={busy} onPress={() => void sendReply(replyPreview)}>
                    <ButtonText>{t(replyStatus === HostedSmsReplyStatus.Pending ? 'dispatcher_desk.hosted_sms.reply_check' : 'dispatcher_desk.hosted_sms.reply_send')}</ButtonText>
                  </Button>
                </>
              ) : (
                <Button variant="outline" isDisabled={busy || !safeToTranslate || !reply.trim()} onPress={() => void previewReply()}>
                  <ButtonText>{t('dispatcher_desk.hosted_sms.reply_preview')}</ButtonText>
                </Button>
              )}
            </>
          ) : null}
          {replyStatusLabel ? <Text accessibilityLiveRegion="polite">{t(`dispatcher_desk.hosted_sms.${replyStatusLabel}`)}</Text> : null}
          {failed ? <Text accessibilityRole="alert">{t('dispatcher_desk.hosted_sms.unavailable')}</Text> : null}
        </VStack>
      ) : null}
      <IntakeThread
        thread={thread}
        notes={notes}
        onTranslate={current === HostedSmsLanguageStatus.Consented ? onTranslate : undefined}
        translateMessageId={selected}
        onConfirmTranslate={onConfirmTranslate}
        translation={translation}
        translationBusy={busy}
      />
    </>
  );
};
