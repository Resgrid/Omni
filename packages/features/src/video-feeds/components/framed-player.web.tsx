import React from 'react';

export interface FramedPlayerProps {
  /** A player address from `framedPlayer`, never an entered link. */
  url: string;
  title: string;
  /** Native only: a page cannot see a frame fail. */
  onError?: () => void;
  testID: string;
}

/**
 * The frame YouTube's and Vimeo's players need, plus the window their "Watch on YouTube" link opens. They refuse to run without their own
 * origin, which is never this app's: `framedPlayer` builds the address on those two hosts only.
 */
export const FRAMED_PLAYER_SANDBOX = 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox';

const fill: React.CSSProperties = { width: '100%', height: '100%', backgroundColor: '#000000', border: 0 };

/** The YouTube or Vimeo player on web and Electron, filling its container. The page's origin is sent: YouTube refuses to play without it. */
export const FramedPlayer: React.FC<FramedPlayerProps> = ({ url, title, testID }) => (
  <iframe
    src={url}
    title={title}
    style={fill}
    sandbox={FRAMED_PLAYER_SANDBOX}
    allow="fullscreen; picture-in-picture; encrypted-media"
    allowFullScreen
    referrerPolicy="strict-origin-when-cross-origin"
    data-testid={testID}
  />
);
