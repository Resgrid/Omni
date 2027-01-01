import React, { useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { FramedPlayer, PlayerWebView } from '../../video-feeds';
import { type LessonVideo, parseVideoPageMessage, videoFilePage } from '../lib/lesson-video';

export interface LinkedVideoSurfaceProps {
  video: Extract<LessonVideo, { kind: 'file' | 'embed' }>;
  title: string;
  /** Where playback starts (seconds); read once, when the surface mounts. */
  startAt: number;
  /** A video file's position (a framed player reports none). */
  onTime: (positionSeconds: number, durationSeconds: number) => void;
  onError: () => void;
}

const VideoFile: React.FC<Omit<LinkedVideoSurfaceProps, 'video' | 'title'> & { url: string }> = ({ url, startAt, onTime, onError }) => {
  const start = useRef(startAt);
  const html = useMemo(() => videoFilePage(url, start.current), [url]);

  const onMessage = (data: string) => {
    const message = parseVideoPageMessage(data);

    if (message?.type === 'time') onTime(message.position, message.duration);
    else if (message?.type === 'error') onError();
  };

  return <PlayerWebView html={html} onMessage={onMessage} onError={onError} testID="lesson-video-file" />;
};

/**
 * A linked lesson video on iOS and Android, on a page this app writes: a typed <video> for a file (expo-video cannot be told the type of
 * a file its server does not name, and iOS then refuses it) or the YouTube/Vimeo player in a frame.
 */
export const LinkedVideoSurface: React.FC<LinkedVideoSurfaceProps> = ({ video, title, startAt, onTime, onError }) => (
  <View style={styles.frame}>
    {video.kind === 'file' ? <VideoFile url={video.url} startAt={startAt} onTime={onTime} onError={onError} /> : <FramedPlayer url={video.url} title={title} onError={onError} testID="lesson-video-embed" />}
  </View>
);

const styles = StyleSheet.create({
  frame: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000000', overflow: 'hidden' },
});
