import { useDispatcherDeskStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import type { GuidedVoiceReport } from '@resgrid/models';
import { Text, VStack } from '@resgrid/ui';
import React, { useEffect, useState } from 'react';
import { AppState } from 'react-native';

export const GuidedVoiceReportPanel = ({ itemId, callId }: { itemId: string; callId: number }) => {
  const { t } = useTranslation();
  const [report, setReport] = useState<GuidedVoiceReport | null>(null);

  useEffect(() => {
    let generation = 0;

    const refresh = async () => {
      const request = ++generation;

      try {
        const result = await useDispatcherDeskStore.getState().guidedVoiceReport(itemId);

        if (request === generation) setReport(result?.CallId === callId ? result : null);
      } catch {
        if (request === generation) setReport(null);
      }
    };

    if (AppState.currentState === 'active') void refresh();

    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
      else {
        generation++;
        setReport(null);
      }
    });

    return () => {
      generation++;
      subscription.remove();
    };
  }, [itemId, callId]);

  if (!report) return null;

  return (
    <VStack className="mb-3 rounded-lg border border-outline-200 p-3" space="sm">
      <Text className="font-semibold">{t('dispatcher_desk.guided_report.title')}</Text>
      {report.Incomplete ? <Text>{t('dispatcher_desk.guided_report.incomplete')}</Text> : null}
      {report.Answers.map((answer) => (
        <VStack key={answer.Key} space="xs">
          <Text className="font-semibold">{answer.Label}</Text>
          {answer.Outcome ? <Text>{t(`dispatcher_desk.guided_report.outcome.${answer.Outcome}`)}</Text> : null}
          {answer.Original ? (
            <Text selectable accessibilityLanguage={report.Language}>
              {t('dispatcher_desk.guided_report.original')} · {answer.Original}
              {answer.SelectedLabel ? ` · ${answer.SelectedLabel}` : null}
            </Text>
          ) : null}
          {answer.Value && answer.Value !== answer.Original ? (
            <Text selectable>
              {t('dispatcher_desk.guided_report.value')} · {answer.Value}
            </Text>
          ) : null}
          {answer.Translation ? (
            <Text selectable accessibilityLanguage={report.DispatcherLanguage}>
              {t('dispatcher_desk.guided_report.translation')} · {answer.Translation}
            </Text>
          ) : null}
        </VStack>
      ))}
    </VStack>
  );
};
