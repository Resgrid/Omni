// Pushes received while the app is open, announced to the modules that re-read server state on them (Unit: the call the
// unit is dispatched to). Native foreground receipts and web/desktop pushes to a focused page both announce.
import { announcePushReceived, onPushReceived, resetPushReceivedListenersForTests } from '../push-received';
import { logger } from './mocks/core';

beforeEach(() => {
  resetPushReceivedListenersForTests();
  logger.warn.mockClear();
});

describe('push received announcements', () => {
  it('tells every listener until it unsubscribes', () => {
    const first = jest.fn();
    const second = jest.fn();
    const stopFirst = onPushReceived(first);
    onPushReceived(second);

    announcePushReceived({ eventCode: 'C41', data: { eventCode: 'C41' }, title: 'Structure fire' });
    expect(first).toHaveBeenCalledWith({ eventCode: 'C41', data: { eventCode: 'C41' }, title: 'Structure fire' });
    expect(second).toHaveBeenCalledTimes(1);

    stopFirst();
    announcePushReceived({ eventCode: 'M5', data: {} });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
  });

  it('keeps telling the rest when one listener fails', () => {
    const after = jest.fn();
    onPushReceived(() => {
      throw new Error('boom');
    });
    onPushReceived(after);

    expect(() => announcePushReceived({ eventCode: 'C41', data: {} })).not.toThrow();
    expect(after).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ message: 'A push received listener failed', context: { error: 'boom' } }));
  });
});
