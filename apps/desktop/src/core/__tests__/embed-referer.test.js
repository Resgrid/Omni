'use strict';

const { EMBED_PLAYER_URLS, withEmbedReferer } = require('../embed-referer');

describe('embed referer', () => {
  it('identifies the app to a framed player when the page sent no address', () => {
    expect(withEmbedReferer({ Accept: '*/*' }, 'com.Resgrid.App')).toEqual({ Accept: '*/*', Referer: 'https://com.resgrid.app/' });
  });

  it('keeps an address the page did send', () => {
    const headers = { referer: 'http://127.0.0.1:29317/' };
    expect(withEmbedReferer(headers, 'com.resgrid.app')).toBe(headers);
  });

  it('touches the two player addresses only', () => {
    expect(EMBED_PLAYER_URLS).toEqual(['https://www.youtube-nocookie.com/embed/*', 'https://player.vimeo.com/video/*']);
  });
});
