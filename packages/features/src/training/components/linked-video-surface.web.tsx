import React from 'react';

import { FramedPlayer } from '../../video-feeds';
import { type LessonVideo, resumePosition, videoFileType } from '../lib/lesson-video';

export interface LinkedVideoSurfaceProps {
  video: Extract<LessonVideo, { kind: 'file' | 'embed' }>;
  title: string;
  /** Where playback starts (seconds). */
  startAt: number;
  /** A video file's position (a framed player reports none). */
  onTime: (positionSeconds: number, durationSeconds: number) => void;
  onError: () => void;
}

const frame: React.CSSProperties = { width: '100%', aspectRatio: '16 / 9', backgroundColor: '#000000' };

/**
 * A linked lesson video on web and Electron. No `crossOrigin` on the file: Academy videos are GitHub release files, served without CORS
 * headers, so a CORS request would refuse to play them.
 */
export const LinkedVideoSurface: React.FC<LinkedVideoSurfaceProps> = ({ video, title, startAt, onTime, onError }) => {
  const report = (event: React.SyntheticEvent<HTMLVideoElement>) => onTime(event.currentTarget.currentTime, event.currentTarget.duration || 0);

  return video.kind === 'file' ? (
    <video
      style={frame}
      controls
      playsInline
      preload="metadata"
      title={title}
      onLoadedMetadata={(event) => {
        const position = resumePosition(startAt, event.currentTarget.duration);

        if (position > 0) event.currentTarget.currentTime = position;
      }}
      onTimeUpdate={report}
      onPause={report}
      onEnded={report}
      onError={onError}
      data-testid="lesson-video-file"
    >
      <source src={video.url} type={videoFileType(video.url)} onError={onError} />
    </video>
  ) : (
    <div style={frame}>
      <FramedPlayer url={video.url} title={title} testID="lesson-video-embed" />
    </div>
  );
};
