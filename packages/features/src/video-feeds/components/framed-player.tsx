import React, { useMemo } from 'react';

import { framedPlayerPage } from '../lib/framed-player';
import { PlayerWebView } from './player-web-view';

export interface FramedPlayerProps {
  /** A player address from `framedPlayer`, never an entered link. */
  url: string;
  title: string;
  onError?: () => void;
  testID: string;
}

/** The YouTube or Vimeo player on iOS and Android, filling its container. */
export const FramedPlayer: React.FC<FramedPlayerProps> = ({ url, title, onError, testID }) => <PlayerWebView html={useMemo(() => framedPlayerPage(url, title), [title, url])} onError={onError} testID={testID} />;
