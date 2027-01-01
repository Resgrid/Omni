import { useTranslation } from '@resgrid/i18n';
import type { LmsCaptionTrackData } from '@resgrid/models';
import { Button, ButtonText, HStack, Text, VStack } from '@resgrid/ui';
import React, { useCallback, useMemo, useRef, useState } from 'react';

import { openInSystemBrowser } from '../lib/launch-browser';
import type { LessonVideo } from '../lib/lesson-video';
import { LinkedVideoSurface } from './linked-video-surface';
import { captionTracks, useVideoCaptions, VideoCaptions } from './video-captions';

export interface LinkedVideoPlayerProps {
  video: Extract<LessonVideo, { kind: 'file' | 'embed' }>;
  title: string;
  lessonCaptions: readonly LmsCaptionTrackData[];
  /** Where the member left off (seconds). */
  resumeAt: number;
  onProgress: (positionSeconds: number, durationSeconds: number) => void;
}

/**
 * A lesson video that is a link, played in the app: a Resgrid Academy file with its captions under the picture and its position
 * reported, or the YouTube/Vimeo player (with its own captions). The browser stays as the way out: when a file does not play, and
 * always for a framed player, whose failures (embedding turned off by the owner, a blocked site) the app cannot see.
 */
export const LinkedVideoPlayer: React.FC<LinkedVideoPlayerProps> = ({ video, title, lessonCaptions, resumeAt, onProgress }) => {
  const { t } = useTranslation();
  const [position, setPosition] = useState(resumeAt);
  const [hasFailed, setHasFailed] = useState(false);
  const positionRef = useRef(resumeAt);
  const isFile = video.kind === 'file';
  const captions = useVideoCaptions(useMemo(() => (isFile ? captionTracks(null, lessonCaptions) : []), [isFile, lessonCaptions]));

  const onTime = useCallback(
    (seconds: number, duration: number) => {
      positionRef.current = seconds;
      setPosition(seconds);
      onProgress(seconds, duration);
    },
    [onProgress]
  );

  const onError = useCallback(() => setHasFailed(true), []);

  const openInBrowser = (
    <Button size="sm" variant={hasFailed ? 'outline' : 'link'} className="self-start" onPress={() => openInSystemBrowser(video.kind === 'embed' ? video.pageUrl : video.url)} testID="lesson-video-browser">
      <ButtonText>{t('training.launch.open_in_browser')}</ButtonText>
    </Button>
  );

  if (hasFailed) {
    return (
      <VStack space="sm" testID="lesson-video-error">
        <Text size="sm" className="text-typography-600">
          {t('training.errors.media_unavailable')}
        </Text>
        <HStack space="sm">
          <Button size="sm" variant="outline" onPress={() => setHasFailed(false)} testID="lesson-video-retry">
            <ButtonText>{t('common.retry')}</ButtonText>
          </Button>
          {openInBrowser}
        </HStack>
      </VStack>
    );
  }

  return (
    <VStack space="sm" testID="lesson-video">
      <LinkedVideoSurface video={video} title={title} startAt={positionRef.current} onTime={onTime} onError={onError} />
      <VideoCaptions captions={captions} position={position} testID="lesson-video" />
      {isFile ? null : openInBrowser}
    </VStack>
  );
};
