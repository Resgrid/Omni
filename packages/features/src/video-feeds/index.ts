// Call video feeds (omni-plan §7.10: Dispatch form/player + Unit format utils). Manage actions only with
// `capabilities.videoFeeds === 'manage'`. Re-exported through one statement.
import { FramedPlayer, type FramedPlayerProps } from './components/framed-player';
import { PlayerWebView, type PlayerWebViewProps } from './components/player-web-view';
import { VideoFeedCard, type VideoFeedCardProps } from './components/video-feed-card';
import { VideoFeedFormSheet, type VideoFeedFormSheetProps } from './components/video-feed-form-sheet';
import { VideoFeedPlayer, type VideoFeedPlayerProps } from './components/video-feed-player';
import { VideoFeedsTab, type VideoFeedsTabProps } from './components/video-feeds-tab';
import { detectFeedFormat, FEED_FORMAT_LABELS, FEED_STATUS_LABELS, FEED_TYPE_LABELS, type FeedPlayback, feedPlayback, isAcceptedFeedUrl, isWebFeedUrl } from './lib/feed-format';
import { framedPlayer, type FramedPlayerLink, htmlAttribute, playerPage } from './lib/framed-player';

export {
  detectFeedFormat,
  FEED_FORMAT_LABELS,
  FEED_STATUS_LABELS,
  FEED_TYPE_LABELS,
  type FeedPlayback,
  feedPlayback,
  FramedPlayer,
  framedPlayer,
  type FramedPlayerLink,
  type FramedPlayerProps,
  htmlAttribute,
  isAcceptedFeedUrl,
  isWebFeedUrl,
  playerPage,
  PlayerWebView,
  type PlayerWebViewProps,
  VideoFeedCard,
  type VideoFeedCardProps,
  VideoFeedFormSheet,
  type VideoFeedFormSheetProps,
  VideoFeedPlayer,
  type VideoFeedPlayerProps,
  VideoFeedsTab,
  type VideoFeedsTabProps,
};
