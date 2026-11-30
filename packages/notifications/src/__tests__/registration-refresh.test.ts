// When a push registration is sent to the server again (registration-refresh.ts), shared by the native and web services.
import { isRegistrationRefreshDue, PUSH_REGISTRATION_CHECK_INTERVAL_MS, PUSH_REGISTRATION_REFRESH_MS } from '../registration-refresh';

describe('isRegistrationRefreshDue', () => {
  const at = 10_000_000;

  it.each([
    ['nothing confirmed yet', 0, at, true],
    ['just registered', at, at, false],
    ['one moment before the period ends', at, at + PUSH_REGISTRATION_REFRESH_MS - 1, false],
    ['the period has ended', at, at + PUSH_REGISTRATION_REFRESH_MS, true],
    ['the clock went back past the registration', at, at - 1, true],
  ])('%s', (_label, registeredAt, now, due) => {
    expect(isRegistrationRefreshDue(registeredAt, now)).toBe(due);
  });

  it('checks more often than it refreshes, so a due registration goes out within one check', () => {
    expect(PUSH_REGISTRATION_CHECK_INTERVAL_MS).toBeLessThan(PUSH_REGISTRATION_REFRESH_MS);
  });
});
