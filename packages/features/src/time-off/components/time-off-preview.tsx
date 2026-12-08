import { type TimeOffRefusalCode, timeOffRefusalCode } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { type TimeOffPreviewResultData, TimeOffRefusal } from '@resgrid/models';
import { HStack, Spinner, Text, VStack } from '@resgrid/ui';
import React from 'react';

import { formatLocalDate, formatTimeOffHours, timeOffRefusalMessage } from '../lib/time-off-format';

export interface TimeOffPreviewProps {
  preview: TimeOffPreviewResultData | null;
  loading: boolean;
  /** Why no preview came back (offline, bad dates), or null. */
  failure: TimeOffRefusalCode | null;
}

const wallTime = (value: string, locale?: string): string => {
  const match = /T(\d{2}):(\d{2})/.exec(value);

  if (!match) return '';

  try {
    return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(new Date(2000, 0, 15, Number(match[1]), Number(match[2])));
  } catch {
    return `${match[1]}:${match[2]}`;
  }
};

/**
 * What the request would do before it is sent (PreviewTimeOff): why it would be refused, the hours and rostered shift days it
 * takes, whether it is approved at once or needs approval (and through the approval chain), full dates and places left.
 */
export const TimeOffPreview: React.FC<TimeOffPreviewProps> = ({ preview, loading, failure }) => {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;

  if (loading && !preview) {
    return (
      <HStack space="sm" className="items-center rounded-xl bg-background-50 p-3" testID="time-off-preview-loading">
        <Spinner size="small" />
        <Text size="sm" className="text-typography-600">
          {t('time_off.preview.checking')}
        </Text>
      </HStack>
    );
  }

  if (!preview) {
    return failure ? (
      <Text size="sm" className="rounded-xl bg-background-50 p-3 text-typography-600" testID="time-off-preview-failed">
        {timeOffRefusalMessage(t, { refusal: failure, fullDates: [] }, locale)}
      </Text>
    ) : null;
  }

  const refused = preview.Refusal !== TimeOffRefusal.None;
  const hours = formatTimeOffHours(preview.Hours, locale);
  const rostered = preview.RosteredDays ?? [];

  return (
    <VStack space="sm" className="rounded-xl border border-outline-200 bg-background-50 p-3" testID="time-off-preview">
      <HStack space="sm" className="items-center justify-between">
        <Text className="font-semibold text-typography-900">{t('time_off.preview.title')}</Text>
        {loading ? <Spinner size="small" /> : null}
      </HStack>
      {refused ? (
        <Text size="sm" className="text-error-600" accessibilityRole="alert" testID="time-off-preview-refusal">
          {timeOffRefusalMessage(t, { refusal: timeOffRefusalCode(preview.Refusal, preview.RefusalName), fullDates: preview.FullDates ?? [] }, locale)}
        </Text>
      ) : (
        <Text size="sm" className={preview.AutoApproves ? 'text-success-700' : 'text-typography-800'} testID="time-off-preview-approval">
          {t(preview.AutoApproves ? 'time_off.preview.auto_approves' : preview.UsesApprovalChain ? 'time_off.preview.approval_chain' : 'time_off.preview.needs_approval')}
        </Text>
      )}
      <Text size="sm" className="text-typography-700" testID="time-off-preview-hours">
        {preview.ShiftDays > 0 ? t('time_off.preview.hours_off', { hours }) : t('time_off.preview.hours_window', { hours })}
      </Text>
      {rostered.length > 0 ? (
        <VStack space="xs" testID="time-off-preview-rostered">
          <Text size="sm" className="font-medium text-typography-800">
            {t('time_off.shift_days', { count: preview.ShiftDays || rostered.length })}
          </Text>
          {rostered.map((day) => (
            <Text key={`${day.ShiftDayId}-${day.LocalStart}`} size="xs" className="text-typography-600">
              {[day.ShiftName, formatLocalDate(day.LocalStart.slice(0, 10), locale), `${wallTime(day.LocalStart, locale)} – ${wallTime(day.LocalEnd, locale)}`].filter(Boolean).join(' · ')}
            </Text>
          ))}
        </VStack>
      ) : (
        <Text size="xs" className="text-typography-500" testID="time-off-preview-not-rostered">
          {t('time_off.preview.no_rostered_days')}
        </Text>
      )}
      {!refused && (preview.FullDates ?? []).length > 0 ? (
        <Text size="sm" className="text-error-600" testID="time-off-preview-full">
          {t('time_off.preview.full_dates', { dates: preview.FullDates.map((date) => formatLocalDate(date, locale)).join(', ') })}
        </Text>
      ) : null}
      {(preview.PlacesLeft ?? []).length > 0 ? (
        <VStack space="xs" testID="time-off-preview-places">
          <Text size="sm" className="font-medium text-typography-800">
            {t('time_off.preview.places_left')}
          </Text>
          {preview.PlacesLeft.map((place) => (
            <Text key={place.Date} size="xs" className="text-typography-600">
              {t('time_off.preview.places_left_row', { date: formatLocalDate(place.Date, locale), count: place.Places })}
            </Text>
          ))}
        </VStack>
      ) : null}
      {preview.DocumentRequired ? (
        <Text size="sm" className="text-warning-700" testID="time-off-preview-document">
          {t('time_off.preview.document_required')}
        </Text>
      ) : null}
    </VStack>
  );
};
