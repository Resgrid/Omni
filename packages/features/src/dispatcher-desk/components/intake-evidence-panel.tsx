import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { type IntakeEvidenceEntry, type IntakeEvidenceFilter, type IntakeEvidencePage, type IntakeEvidenceReview, type SiteHandoffBrief, useDispatcherDeskStore } from '@resgrid/data';
import { type AudioClipHandle, useCallFormHookPoints } from '@resgrid/features/calls';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { Button, ButtonText, HStack, Input, InputField, Text, Textarea, TextareaInput, VStack } from '@resgrid/ui';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

const reviewActions = [
  [1, 'flagged'],
  [2, 'assigned'],
  [3, 'corrected'],
  [4, 'acknowledged'],
] as const;

/** When an evidence entry was recorded, in the department's zone. */
const RECORDED_ON: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' };

export function IntakeEvidencePanel({ callId, canWriteBrief }: { callId: number; canWriteBrief: boolean }) {
  const { t, i18n } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const { playRestrictedAudio } = useCallFormHookPoints();
  const [filter, setFilter] = useState<IntakeEvidenceFilter>({});
  const [applied, setApplied] = useState<IntakeEvidenceFilter>({});
  const [review, setReview] = useState<IntakeEvidenceEntry>();
  const [action, setAction] = useState<IntakeEvidenceReview['Action']>(1);
  const [detail, setDetail] = useState('');
  const [reviewerId, setReviewerId] = useState('');
  const [changesFact, setChangesFact] = useState(false);
  const [playing, setPlaying] = useState(false);
  const audio = useRef<{ request: AbortController; player?: AudioClipHandle } | undefined>(undefined);
  const [page, setPage] = useState<IntakeEvidencePage>();
  const [brief, setBrief] = useState<SiteHandoffBrief>();
  const [summary, setSummary] = useState('');
  const [recipient, setRecipient] = useState('');
  const [outstanding, setOutstanding] = useState('');
  const [acknowledged, setAcknowledged] = useState('');
  const [channel, setChannel] = useState<string>();
  const [error, setError] = useState(false);
  const generation = useRef(0);
  const busy = useRef(false);

  const stopAudio = useCallback(() => {
    audio.current?.request.abort();
    audio.current?.player?.stop();
    audio.current = undefined;
    setPlaying(false);
  }, []);

  const clearReview = useCallback(() => {
    setReview(undefined);
    setAction(1);
    setDetail('');
    setReviewerId('');
    setChangesFact(false);
  }, []);

  const invalidate = useCallback(() => {
    generation.current++;
  }, []);

  const clear = useCallback(() => {
    invalidate();
    stopAudio();
    clearReview();
    setFilter({});
    setApplied({});
    setPage(undefined);
    setBrief(undefined);
    setSummary('');
    setRecipient('');
    setOutstanding('');
    setAcknowledged('');
    setError(false);
  }, [clearReview, invalidate, stopAudio]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') clear();
    });

    return () => {
      invalidate();
      subscription.remove();
      stopAudio();
    };
  }, [callId, clear, invalidate, stopAudio]);

  const load = async (kind?: string, extend = false, criteria = applied) => {
    const request = ++generation.current;
    const store = useDispatcherDeskStore.getState();
    setError(false);

    if (!extend) {
      setPage(undefined);
      setChannel(kind);
      stopAudio();
    }

    const [evidence, handoff] = await Promise.allSettled([store.intakeEvidence(callId, kind, extend ? page?.Next : undefined, criteria), store.siteHandoffBrief(callId)]);

    if (request !== generation.current || AppState.currentState !== 'active') return;

    if (evidence.status === 'fulfilled') setPage(extend && page ? { Entries: [...page.Entries, ...evidence.value.Entries], Next: evidence.value.Next } : evidence.value);

    if (handoff.status === 'fulfilled') setBrief(handoff.value);

    if (evidence.status === 'rejected' && handoff.status === 'rejected') setError(true);
  };

  const play = async (entry: IntakeEvidenceEntry) => {
    if (!playRestrictedAudio || !entry.AudioSource || AppState.currentState !== 'active') return;
    stopAudio();
    const request = new AbortController();
    audio.current = { request };
    setPlaying(true);

    try {
      const bytes = await useDispatcherDeskStore.getState().intakeEvidenceAudio(callId, entry, request.signal);

      if (request.signal.aborted) return;

      const player = await playRestrictedAudio(bytes, () => {
        if (audio.current?.request === request) stopAudio();
      });

      if (request.signal.aborted) player.stop();
      else if (audio.current?.request === request) audio.current.player = player;
    } catch {
      if (!request.signal.aborted) {
        stopAudio();
        setError(true);
      }
    }
  };

  const saveReview = async () => {
    if (!review || !detail.trim() || busy.current || AppState.currentState !== 'active') return;
    const request = generation.current;
    setError(false);
    busy.current = true;

    try {
      await useDispatcherDeskStore.getState().reviewIntakeEvidence(callId, {
        Source: review.Source,
        ExpectedRevision: review.ReviewRevision,
        Action: action,
        ReviewerId: action === 2 ? reviewerId.trim() : undefined,
        Detail: detail.trim(),
        ChangesDispatchedFact: action === 3 && changesFact,
      });

      if (request === generation.current) {
        clearReview();
        await load(channel);
      }
    } catch {
      if (request === generation.current) setError(true);
    } finally {
      busy.current = false;
    }
  };

  const save = async (ack: boolean) => {
    if (!brief || busy.current || AppState.currentState !== 'active') return;
    const request = generation.current;
    busy.current = true;
    setError(false);

    try {
      await useDispatcherDeskStore.getState().saveSiteHandoffBrief(callId, {
        Revision: brief.Revision,
        ...(ack ? { AcknowledgedBy: acknowledged } : { Summary: summary, Recipient: recipient, Outstanding: outstanding || undefined }),
      });

      if (request !== generation.current) return;
      setSummary('');
      setRecipient('');
      setOutstanding('');
      setAcknowledged('');
      await load(channel);
    } catch {
      if (request === generation.current) setError(true);
    } finally {
      busy.current = false;
    }
  };

  return (
    <VStack className="mb-3 rounded-lg border border-outline-200 p-3" space="sm">
      <Button variant="outline" onPress={() => void load()}>
        <ButtonText>{t('dispatcher_desk.evidence.title')}</ButtonText>
      </Button>
      {error ? <Text>{t('dispatcher_desk.evidence.unavailable')}</Text> : null}
      {page ? (
        <>
          <HStack className="flex-wrap" space="xs">
            {['voice', 'sms', 'captions', 'playback', 'location', 'review'].map((kind) => (
              <Button key={kind} variant="outline" onPress={() => void load(kind)}>
                <ButtonText>{t(`dispatcher_desk.evidence.${kind}`)}</ButtonText>
              </Button>
            ))}
          </HStack>
          <HStack className="flex-wrap" space="xs">
            {['', 'reporter', 'dispatcher', 'system'].map((speaker) => (
              <Button key={speaker || 'all'} variant={(filter.speaker ?? '') === speaker ? 'solid' : 'outline'} onPress={() => setFilter({ ...filter, speaker: speaker || undefined })}>
                <ButtonText>{t(`dispatcher_desk.evidence.${speaker || 'all'}`)}</ButtonText>
              </Button>
            ))}
          </HStack>
          <Input>
            <InputField
              placeholder={t('dispatcher_desk.evidence.question')}
              accessibilityLabel={t('dispatcher_desk.evidence.question')}
              value={filter.question ?? ''}
              maxLength={160}
              onChangeText={(question) => setFilter({ ...filter, question })}
            />
          </Input>
          <HStack className="flex-wrap" space="xs">
            <Button variant={filter.flaggedOnly ? 'solid' : 'outline'} onPress={() => setFilter({ ...filter, flaggedOnly: !filter.flaggedOnly })}>
              <ButtonText>{t('dispatcher_desk.evidence.flaggedOnly')}</ButtonText>
            </Button>
            <Button
              variant="outline"
              onPress={() => {
                setApplied(filter);
                void load(channel, false, filter);
              }}
            >
              <ButtonText>{t('dispatcher_desk.evidence.filter')}</ButtonText>
            </Button>
            {playing ? (
              <Button variant="outline" onPress={stopAudio}>
                <ButtonText>{t('dispatcher_desk.evidence.stopSource')}</ButtonText>
              </Button>
            ) : null}
          </HStack>
          {page.Entries.map((entry) => (
            <VStack key={`${entry.Source.SubjectKey}:${entry.Source.Revision}`} space="xs">
              <Text className="font-semibold">
                {t(`dispatcher_desk.evidence.${entry.Channel}`)} · {entry.Outcome}
              </Text>
              <Text>
                {formatUtcInDepartmentTime(entry.Source.RecordedOnUtc, timeZone, RECORDED_ON, i18n.language)} · {entry.Speaker ? t(`dispatcher_desk.evidence.${entry.Speaker}`) : ''} {entry.ActorId ?? ''}
              </Text>
              {entry.Question ? <Text>{entry.Question}</Text> : null}
              {entry.Original ? <Text selectable>{entry.Original}</Text> : null}
              {entry.Translation ? <Text selectable>{entry.Translation}</Text> : null}
              <HStack className="flex-wrap" space="xs">
                {entry.HasAudio && entry.AudioSource && playRestrictedAudio ? (
                  <Button variant="outline" onPress={() => void play(entry)}>
                    <ButtonText>{t('dispatcher_desk.evidence.playSource')}</ButtonText>
                  </Button>
                ) : null}
                {entry.Channel !== 'review' ? (
                  <Button
                    variant="outline"
                    onPress={() => {
                      clearReview();
                      setReview(entry);
                    }}
                  >
                    <ButtonText>{t('dispatcher_desk.evidence.review')}</ButtonText>
                  </Button>
                ) : null}
              </HStack>
            </VStack>
          ))}
          {review ? (
            <VStack space="xs">
              <HStack className="flex-wrap" space="xs">
                {reviewActions.map(([value, key]) => (
                  <Button key={key} variant={action === value ? 'solid' : 'outline'} onPress={() => setAction(value)}>
                    <ButtonText>{t(`dispatcher_desk.evidence.${key}`)}</ButtonText>
                  </Button>
                ))}
              </HStack>
              {action === 2 ? (
                <Input>
                  <InputField placeholder={t('dispatcher_desk.evidence.reviewer')} accessibilityLabel={t('dispatcher_desk.evidence.reviewer')} value={reviewerId} onChangeText={setReviewerId} maxLength={128} />
                </Input>
              ) : null}
              <Textarea>
                <TextareaInput placeholder={t('dispatcher_desk.evidence.details')} accessibilityLabel={t('dispatcher_desk.evidence.details')} value={detail} maxLength={500} onChangeText={setDetail} />
              </Textarea>
              {action === 3 ? (
                <Button variant={changesFact ? 'solid' : 'outline'} onPress={() => setChangesFact(!changesFact)}>
                  <ButtonText>{t('dispatcher_desk.evidence.changesFact')}</ButtonText>
                </Button>
              ) : null}
              <Button isDisabled={!detail.trim() || (action === 2 && !reviewerId.trim())} onPress={() => void saveReview()}>
                <ButtonText>{t('dispatcher_desk.evidence.save')}</ButtonText>
              </Button>
            </VStack>
          ) : null}
          {page.Next ? (
            <Button variant="outline" onPress={() => void load(channel, true)}>
              <ButtonText>{t('dispatcher_desk.evidence.more')}</ButtonText>
            </Button>
          ) : null}
        </>
      ) : null}
      {brief ? (
        <VStack space="xs">
          <Text className="font-semibold">{t('dispatcher_desk.evidence.handoff')}</Text>
          {brief.Summary ? <Text selectable>{brief.Summary}</Text> : null}
          {brief.Recipient ? <Text>{brief.Recipient}</Text> : null}
          {brief.OutstandingQuestions ? <Text selectable>{brief.OutstandingQuestions}</Text> : null}
          {brief.AcknowledgedBy ? (
            <Text>
              {t('dispatcher_desk.evidence.acknowledged')} · {brief.AcknowledgedBy}
            </Text>
          ) : null}
          {canWriteBrief ? (
            <>
              <Textarea>
                <TextareaInput accessibilityLabel={t('dispatcher_desk.evidence.summary')} placeholder={t('dispatcher_desk.evidence.summary')} value={summary} maxLength={1800} onChangeText={setSummary} />
              </Textarea>
              <Input>
                <InputField accessibilityLabel={t('dispatcher_desk.evidence.recipient')} placeholder={t('dispatcher_desk.evidence.recipient')} value={recipient} maxLength={160} onChangeText={setRecipient} />
              </Input>
              <Textarea>
                <TextareaInput accessibilityLabel={t('dispatcher_desk.evidence.questions')} placeholder={t('dispatcher_desk.evidence.questions')} value={outstanding} maxLength={600} onChangeText={setOutstanding} />
              </Textarea>
              <Button isDisabled={!summary.trim() || !recipient.trim()} onPress={() => void save(false)}>
                <ButtonText>{t('dispatcher_desk.evidence.save')}</ButtonText>
              </Button>
              {brief.Revision > 0 && !brief.AcknowledgedBy ? (
                <>
                  <Input>
                    <InputField
                      accessibilityLabel={t('dispatcher_desk.evidence.acknowledged')}
                      placeholder={t('dispatcher_desk.evidence.acknowledged')}
                      value={acknowledged}
                      maxLength={160}
                      onChangeText={setAcknowledged}
                    />
                  </Input>
                  <Button isDisabled={!acknowledged.trim()} onPress={() => void save(true)}>
                    <ButtonText>{t('dispatcher_desk.evidence.acknowledged')}</ButtonText>
                  </Button>
                </>
              ) : null}
            </>
          ) : null}
        </VStack>
      ) : null}
    </VStack>
  );
}
