/** A YouTube or Vimeo video as their own player, to frame in the app. */
export interface FramedPlayerLink {
  /** The player's address: rebuilt from the video id, so nothing else in an entered link reaches the page. */
  url: string;
  /** The video's own page, for a browser: a YouTube player address opened by itself is refused (Error 153). */
  pageUrl: string;
}

const YOUTUBE_HOST = String.raw`^https?:\/\/(?:(?:www|m)\.)?youtube(?:-nocookie)?\.com`;
const YOUTUBE_ID = '([A-Za-z0-9_-]{6,20})';
const LINK_END = String.raw`(?:[/?#&].*)?$`;

/** A channel's current live stream, by channel id. Tried first: `live_stream` reads as a video id too. */
const YOUTUBE_CHANNEL_LIVE = [
  new RegExp(String.raw`${YOUTUBE_HOST}\/embed\/live_stream\?(?:[^#]*&)?channel=(UC[A-Za-z0-9_-]{10,30})${LINK_END}`, 'i'),
  new RegExp(String.raw`${YOUTUBE_HOST}\/channel\/(UC[A-Za-z0-9_-]{10,30})\/live${LINK_END}`, 'i'),
];

const YOUTUBE_VIDEO = [
  new RegExp(String.raw`${YOUTUBE_HOST}\/watch\/?\?(?:[^#]*&)?v=${YOUTUBE_ID}${LINK_END}`, 'i'),
  new RegExp(String.raw`${YOUTUBE_HOST}\/(?:embed|live|shorts)\/(?!live_stream)${YOUTUBE_ID}${LINK_END}`, 'i'),
  new RegExp(String.raw`^https?:\/\/youtu\.be\/${YOUTUBE_ID}${LINK_END}`, 'i'),
];

const VIMEO_VIDEO = /^https?:\/\/(?:(?:www\.)?vimeo\.com|player\.vimeo\.com\/video)\/(\d{1,15})(?:\/([0-9a-f]{6,20}))?(?:[/?#].*)?$/i;

/** An unlisted Vimeo video's key (`?h=`), without which its player refuses. */
const VIMEO_KEY = /[?&]h=([0-9a-f]{6,20})(?:[&#]|$)/i;

const firstMatch = (patterns: readonly RegExp[], link: string): string | null => {
  for (const pattern of patterns) {
    const found = pattern.exec(link)?.[1];

    if (found) return found;
  }

  return null;
};

/** The YouTube or Vimeo player for a link to a video in any of its usual forms (watch, share, live, player), or null for any other link. */
export function framedPlayer(entered: string | null | undefined): FramedPlayerLink | null {
  const link = entered?.trim() ?? '';
  const channel = firstMatch(YOUTUBE_CHANNEL_LIVE, link);

  if (channel) return { url: `https://www.youtube-nocookie.com/embed/live_stream?channel=${channel}&playsinline=1&rel=0`, pageUrl: `https://www.youtube.com/channel/${channel}/live` };

  const video = firstMatch(YOUTUBE_VIDEO, link);

  if (video) return { url: `https://www.youtube-nocookie.com/embed/${video}?playsinline=1&rel=0`, pageUrl: `https://www.youtube.com/watch?v=${video}` };

  const vimeo = VIMEO_VIDEO.exec(link);
  const id = vimeo?.[1];

  if (!id) return null;

  const key = vimeo?.[2] ?? VIMEO_KEY.exec(link)?.[1];

  return { url: `https://player.vimeo.com/video/${id}${key ? `?h=${key}` : ''}`, pageUrl: `https://vimeo.com/${id}${key ? `/${key}` : ''}` };
}

const HTML_REFERENCES = new Map<string, string>([
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
  ['"', '&quot;'],
  ["'", '&#39;'],
]);

/** Text for an HTML attribute value. */
export const htmlAttribute = (value: string): string => value.replace(/[&<>"']/g, (character) => HTML_REFERENCES.get(character) ?? character);

/** A page for the native web view with one player filling it. */
export const playerPage = (body: string): string =>
  `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="strict-origin-when-cross-origin"><style>html,body{margin:0;height:100%;background:#000;overflow:hidden}video,iframe{display:block;width:100%;height:100%;border:0}</style></head><body>${body}</body></html>`;

/** The page the native web view frames a YouTube or Vimeo player in. */
export const framedPlayerPage = (url: string, title: string): string =>
  playerPage(`<iframe src="${htmlAttribute(url)}" title="${htmlAttribute(title)}" allow="fullscreen; picture-in-picture; encrypted-media" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`);
