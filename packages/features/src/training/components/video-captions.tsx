import { fetchSignedCaptions } from '@resgrid/data';
import { OptionChips } from '@resgrid/features/calls/components/option-chips';
import { useTranslation } from '@resgrid/i18n';
import type { LmsCaptionTrackData } from '@resgrid/models';
import { Text } from '@resgrid/ui';
import React, { useEffect, useState } from 'react';

import { type CaptionCue, cueAt, parseWebVtt } from '../lib/webvtt';

const OFF = 'off';

/** The caption tracks to offer: the signed ones from the playlist, then the lesson's own https tracks for locales not covered. */
export function captionTracks(playlist: readonly LmsCaptionTrackData[] | null | undefined, lesson: readonly LmsCaptionTrackData[]): LmsCaptionTrackData[] {
  const tracks = (playlist ?? []).filter((track) => !!track.Url && !!track.Locale);
  const locales = new Set(tracks.map((track) => track.Locale));

  return [...tracks, ...lesson.filter((track) => !!track.Url && /^https:\/\//i.test(track.Url) && !!track.Locale && !locales.has(track.Locale))];
}

/** The track in the app's language (by its two-letter code), else none: captions start off unless they match the reader. */
export const preferredTrack = (tracks: readonly LmsCaptionTrackData[], language: string | undefined): string => {
  const code = (language ?? '').slice(0, 2).toLowerCase();

  return tracks.find((track) => (track.Locale ?? '').slice(0, 2).toLowerCase() === code)?.Locale ?? OFF;
};

/**
 * The captions shown: the member's own choice while it is still offered (Off included, so a refreshed playlist never turns captions
 * back on), else the track in the app's language. `chosen` is null until the member picks.
 */
export const shownTrack = (tracks: readonly LmsCaptionTrackData[], chosen: string | null, language: string | undefined): string =>
  chosen !== null && (chosen === OFF || tracks.some((track) => track.Locale === chosen)) ? chosen : preferredTrack(tracks, language);

export interface VideoCaptionsState {
  tracks: readonly LmsCaptionTrackData[];
  /** The chosen track's locale, or `off`. */
  locale: string;
  cues: readonly CaptionCue[];
  choose: (locale: string) => void;
}

/** The captions of a lesson video: the track shown and its cues, read when it changes. */
export function useVideoCaptions(tracks: readonly LmsCaptionTrackData[]): VideoCaptionsState {
  const { i18n } = useTranslation();
  const [chosen, setChosen] = useState<string | null>(null);
  const [cues, setCues] = useState<CaptionCue[]>([]);
  const locale = shownTrack(tracks, chosen, i18n?.language);
  const url = tracks.find((track) => track.Locale === locale)?.Url ?? null;

  useEffect(() => {
    let current = true;
    setCues([]);

    if (url)
      fetchSignedCaptions(url)
        .then((text) => {
          if (current) setCues(parseWebVtt(text));
        })
        .catch(() => undefined);

    return () => {
      current = false;
    };
  }, [url]);

  return { tracks, locale, cues, choose: setChosen };
}

/** The caption choice and the cue at `position`, under the picture. */
export const VideoCaptions: React.FC<{ captions: VideoCaptionsState; position: number; testID: string }> = ({ captions, position, testID }) => {
  const { t } = useTranslation();
  const cue = captions.locale === OFF ? null : cueAt(captions.cues, position);

  return (
    <>
      {captions.tracks.length > 0 ? (
        <OptionChips
          options={[{ value: OFF, label: t('training.captions_off') }, ...captions.tracks.map((track) => ({ value: track.Locale ?? '', label: track.Label || (track.Locale ?? '') }))]}
          selected={[captions.locale]}
          onToggle={captions.choose}
          scroll
          accessibilityLabel={t('training.captions')}
          testID={`${testID}-captions`}
        />
      ) : null}
      {cue ? (
        <Text className="rounded-md bg-background-900 p-2 text-center text-typography-0" accessibilityLiveRegion="polite" testID={`${testID}-cue`}>
          {cue.text}
        </Text>
      ) : null}
    </>
  );
};
