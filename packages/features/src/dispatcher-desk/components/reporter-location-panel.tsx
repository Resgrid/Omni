import { formatUtcInDepartmentTime } from '@resgrid/core/utils/dates';
import { useDispatcherDeskStore } from '@resgrid/data';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { type ReporterLocationState, ReporterLocationStatus } from '@resgrid/models';
import { Button, ButtonText, HStack, Pressable, Text, Textarea, TextareaInput, VStack } from '@resgrid/ui';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { ReporterLocationMap, type ReporterMapPoint } from './reporter-location-map';

const labels = ['ready', 'sending', 'accepted', 'unconfirmed', 'submitted', 'declined', 'expired', 'revoked', 'reviewed', 'dismissed', 'delivered', 'delivery_failed', 'applied'];

/** When the reporter's device took the fix, in the department's zone. */
const DEVICE_TIME: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' };

export const ReporterLocationPanel = ({ itemId, initialLanguage }: { itemId: string; initialLanguage: 'en' | 'es' }) => {
  const { t, i18n } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const [state, setState] = useState<ReporterLocationState | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [permission, setPermission] = useState(false);
  const [language, setLanguage] = useState(initialLanguage);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  // Reads of the state (each newer one wins) and the panel's lifetime (backgrounding or leaving ends it): an action's busy flag and
  // permission are cleared by the action itself, so a read that starts meanwhile (the poll) never leaves them set, and an action from
  // before backgrounding never clears them for a newer one.
  const latest = useRef(0);
  const lifecycle = useRef(0);

  const refresh = useCallback(() => {
    const generation = ++latest.current;
    void useDispatcherDeskStore
      .getState()
      .locationStatus(itemId)
      .catch(() => null)
      .then((next) => {
        if (latest.current === generation) setState(next);
      });
  }, [itemId]);

  useEffect(() => {
    const invalidate = () => {
      latest.current++;
      lifecycle.current++;
    };

    refresh();

    const subscription = AppState.addEventListener('change', (current) => {
      if (current === 'active') refresh();
      else {
        invalidate();
        setState(null);
        setPermission(false);
        setReason('');
        setError(false);
        setBusy(false);
      }
    });

    return () => {
      invalidate();
      subscription.remove();
    };
  }, [refresh]);

  const awaiting =
    state?.Status === ReporterLocationStatus.Sending ||
    state?.Status === ReporterLocationStatus.CarrierAccepted ||
    state?.Status === ReporterLocationStatus.DeliveryUnconfirmed ||
    state?.Status === ReporterLocationStatus.Delivered;

  useEffect(() => {
    if (!awaiting) return;

    const timer = setInterval(() => {
      if (AppState.currentState === 'active') refresh();
    }, 8000);

    return () => clearInterval(timer);
  }, [awaiting, refresh]);

  const run = async (action: 'request' | 'revoke' | 'review' | 'apply', accept?: boolean) => {
    if (!state) return;
    const generation = ++latest.current;
    const life = lifecycle.current;
    setBusy(true);
    setError(false);

    try {
      const next = await useDispatcherDeskStore.getState().locationChange(action, {
        ItemId: itemId,
        Revision: state.Revision,
        Permission: permission,
        Language: language,
        Accept: accept,
        Reason: reason,
      });

      if (generation === latest.current) {
        setError(!next);

        if (next) setState(next);
      }
    } catch {
      if (generation === latest.current) setError(true);
    } finally {
      if (life === lifecycle.current) {
        setPermission(false);
        setBusy(false);
      }
    }
  };

  if (!state) return null;
  const observation = state.Status === ReporterLocationStatus.Declined ? null : state.Observation;

  const site = state.SiteMatch?.Site;

  const sitePoints = site
    ? [
        { key: 'incident_point', point: site.Incident },
        { key: 'responder_entrance', point: site.Entrance },
        { key: 'meeting_point', point: site.MeetingPoint },
      ]
    : [];

  const relevanceLabel = observation ? ['unsure', 'at_incident', 'elsewhere'][observation.Relevance] : null;

  const mapPoints: ReporterMapPoint[] = [];

  if (observation?.Latitude != null && observation.Longitude != null) {
    mapPoints.push({ id: 'reporter', label: t('dispatcher_desk.reporter_location.candidate'), latitude: observation.Latitude, longitude: observation.Longitude, accuracy: observation.AccuracyMeters });
  }

  if (observation?.SuggestedIncidentLatitude != null && observation.SuggestedIncidentLongitude != null) {
    mapPoints.push({ id: 'suggestion', label: t('dispatcher_desk.reporter_location.incident_point'), latitude: observation.SuggestedIncidentLatitude, longitude: observation.SuggestedIncidentLongitude });
  }

  for (const { key, point } of sitePoints) {
    if (point) mapPoints.push({ id: key, label: point.Label || t(`dispatcher_desk.reporter_location.${key}`), latitude: point.Latitude, longitude: point.Longitude });
  }

  return (
    <VStack className="mb-3 rounded-lg border border-outline-200 p-3" space="sm" testID="desk-reporter-location">
      <Button variant="outline" onPress={() => setExpanded((value) => !value)}>
        <ButtonText>{t('dispatcher_desk.reporter_location.title')}</ButtonText>
      </Button>
      {site?.AccessChange ? (
        <VStack space="xs">
          {site.AccessChange.EntranceClosed ? <Text>{t('dispatcher_desk.evidence.entrance_closed')}</Text> : null}
          {site.AccessChange.Instructions ? <Text selectable>{site.AccessChange.Instructions}</Text> : null}
          {site.AccessChange.EscortContact ? (
            <Text selectable>
              {t('dispatcher_desk.evidence.escort')} · {site.AccessChange.EscortContact}
            </Text>
          ) : null}
        </VStack>
      ) : null}
      {state.Status !== ReporterLocationStatus.Ready ? <Text accessibilityLiveRegion="polite">{t(`dispatcher_desk.reporter_location.${labels[state.Status]}`)}</Text> : null}
      {observation ? (
        <>
          <Text>{t('dispatcher_desk.reporter_location.candidate')}</Text>
          {observation.Latitude != null ? (
            <Text selectable>
              {observation.Latitude}, {observation.Longitude}
              {observation.AccuracyMeters != null ? ` (±${observation.AccuracyMeters} m)` : ''}
            </Text>
          ) : null}
          {observation.DeviceTime ? <Text>{formatUtcInDepartmentTime(observation.DeviceTime, timeZone, DEVICE_TIME, i18n.language)}</Text> : null}
          {observation.SiteCode ? (
            <Text selectable>
              {t('dispatcher_desk.reporter_location.site_code')} {observation.SiteCode}
            </Text>
          ) : null}
          {observation.Landmark ? <Text selectable>{observation.Landmark}</Text> : null}
          {relevanceLabel ? <Text>{t(`dispatcher_desk.reporter_location.${relevanceLabel}`)}</Text> : null}
          {observation.SuggestedIncidentLatitude != null ? (
            <Text selectable>
              {t('dispatcher_desk.reporter_location.incident_point')} {observation.SuggestedIncidentLatitude}, {observation.SuggestedIncidentLongitude}
            </Text>
          ) : null}
        </>
      ) : null}
      {site ? <Text>{site.Label}</Text> : null}
      {sitePoints.map(({ key, point }) =>
        point ? (
          <Text key={key} selectable>
            {t(`dispatcher_desk.reporter_location.${key}`)} · {point.Label} · {point.Latitude}, {point.Longitude}
          </Text>
        ) : null
      )}
      <ReporterLocationMap points={mapPoints} />
      {state.CanApplyIncidentPoint ? (
        <Button isDisabled={busy} variant="outline" onPress={() => void run('apply')}>
          <ButtonText>{t('dispatcher_desk.reporter_location.apply')}</ButtonText>
        </Button>
      ) : null}
      {state.Status === ReporterLocationStatus.Submitted ? (
        <>
          <Textarea>
            <TextareaInput accessibilityLabel={t('dispatcher_desk.reporter_location.reason')} placeholder={t('dispatcher_desk.reporter_location.reason')} value={reason} onChangeText={setReason} maxLength={300} />
          </Textarea>
          <HStack space="sm" className="flex-wrap">
            <Button isDisabled={busy || !reason.trim()} onPress={() => void run('review', true)}>
              <ButtonText>{t('dispatcher_desk.reporter_location.accept')}</ButtonText>
            </Button>
            <Button variant="outline" isDisabled={busy || !reason.trim()} onPress={() => void run('review', false)}>
              <ButtonText>{t('dispatcher_desk.reporter_location.dismiss')}</ButtonText>
            </Button>
          </HStack>
        </>
      ) : null}
      {state.ReviewNote ? <Text selectable>{state.ReviewNote}</Text> : null}
      {expanded && state.Status !== ReporterLocationStatus.Submitted ? (
        <>
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: permission }} onPress={() => setPermission((value) => !value)}>
            <Text>
              {permission ? '✓ ' : '□ '}
              {t('dispatcher_desk.reporter_location.permission')}
            </Text>
          </Pressable>
          <HStack space="sm" className="flex-wrap">
            <Button variant={language === 'en' ? 'solid' : 'outline'} onPress={() => setLanguage('en')}>
              <ButtonText>{t('dispatcher_desk.reporter_location.english')}</ButtonText>
            </Button>
            <Button variant={language === 'es' ? 'solid' : 'outline'} onPress={() => setLanguage('es')}>
              <ButtonText>{t('dispatcher_desk.reporter_location.spanish')}</ButtonText>
            </Button>
          </HStack>
          <HStack space="sm" className="flex-wrap">
            <Button isDisabled={busy || !permission || state.Status === ReporterLocationStatus.Sending} onPress={() => void run('request')}>
              <ButtonText>{t('dispatcher_desk.reporter_location.send')}</ButtonText>
            </Button>
            {awaiting ? (
              <Button variant="outline" isDisabled={busy} onPress={() => void run('revoke')}>
                <ButtonText>{t('dispatcher_desk.reporter_location.revoke')}</ButtonText>
              </Button>
            ) : null}
          </HStack>
        </>
      ) : null}
      {error ? <Text accessibilityRole="alert">{t('dispatcher_desk.reporter_location.error')}</Text> : null}
    </VStack>
  );
};
