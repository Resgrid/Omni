'use strict';
// The page address sent to framed video players. The app's page is app://, which browsers never send as a Referer, and YouTube refuses
// a player whose page does not identify itself (Error 153). It asks apps to use their application id. No electron import (unit-tested).

/** webRequest filter: the players call video feeds and training lessons frame (@resgrid/features video-feeds/lib/framed-player.ts). */
const EMBED_PLAYER_URLS = ['https://www.youtube-nocookie.com/embed/*', 'https://player.vimeo.com/video/*'];

/**
 * The request's headers with a Referer when it has none.
 * @param {Record<string, string>} requestHeaders
 * @param {string} appId the Electron application id
 */
function withEmbedReferer(requestHeaders, appId) {
  const hasReferer = Object.keys(requestHeaders).some((name) => name.toLowerCase() === 'referer');

  return hasReferer ? requestHeaders : { ...requestHeaders, Referer: `https://${appId.toLowerCase()}/` };
}

module.exports = { EMBED_PLAYER_URLS, withEmbedReferer };
