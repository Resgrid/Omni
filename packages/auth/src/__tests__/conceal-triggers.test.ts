import { protectedGrantSource } from '../data-protection/grant-provider';
import { ANDROID_BACKGROUND_GRACE_MS, dataProtectionStore, openStepUpPrompt, verifyStepUpOtp } from '../data-protection/grant-store';
import { duringSystemCeremony } from '../passkeys/system-ceremony';
import { lockPersonalSession, personalLockStore } from '../personal-lock/personal-lock-store';
import { refreshEngine, useAuthStore } from '../session/auth-store';
import { __setAppState, __setPlatformOS } from './fakes/react-native';
import { type Harness, setupHarness } from './helpers/harness';
import { tokenResponse } from './helpers/jwt';

const grant = { GrantId: 'g', GrantToken: 'grant-token', StepUpExpiresOnUtc: '2099-01-01T00:00:00', StepUpWindowMinutes: 15 };

const held = (): boolean => dataProtectionStore.getState().grantToken !== null;

describe('what conceals protected data besides expiry and sign-out', () => {
  let h: Harness;

  beforeEach(async () => {
    h = setupHarness('dispatch');
    h.server.on('POST', '/connect/token', { data: tokenResponse() });
    h.server.on('POST', '/DataProtection/VerifyStepUp', { data: grant });
    await useAuthStore.getState().login({ username: 'dispatcher', password: 'correct horse' });
    await verifyStepUpOtp('123456');
    expect(held()).toBe(true);
  });

  afterEach(() => {
    __setPlatformOS('ios');
    __setAppState('active');
    refreshEngine.endSession();
    jest.restoreAllMocks();
  });

  it('the personal lock', () => {
    lockPersonalSession();
    expect(personalLockStore.getState().isLocked).toBe(true);
    expect(held()).toBe(false);
  });

  it('leaving the app, but not a system sheet over it (inactive)', () => {
    __setAppState('inactive');
    expect(held()).toBe(true);
    __setAppState('background');
    expect(held()).toBe(false);
  });

  it('tells the layers that hold revealed data once, whatever ended the grant', () => {
    const ended = jest.fn();
    const stop = protectedGrantSource.onEnd(ended);
    expect(protectedGrantSource.isHeld()).toBe(true);
    __setAppState('background');
    expect(ended).toHaveBeenCalledTimes(1);
    expect(protectedGrantSource.isHeld()).toBe(false);
    __setAppState('active');
    __setAppState('background');
    expect(ended).toHaveBeenCalledTimes(1);
    stop();
  });

  it('not a passkey or browser prompt that sends the app to the background, until it ends there', async () => {
    let finish: () => void = () => undefined;
    const ceremony = duringSystemCeremony(() => new Promise<void>((resolve) => (finish = resolve)));
    __setAppState('background');
    expect(held()).toBe(true);
    finish();
    await ceremony;
    expect(held()).toBe(false);
  });

  it('keeps the grant when the prompt returns to the app before it ends', async () => {
    let finish: () => void = () => undefined;
    const ceremony = duringSystemCeremony(() => new Promise<void>((resolve) => (finish = resolve)));
    __setAppState('background');
    __setAppState('active');
    finish();
    await ceremony;
    expect(held()).toBe(true);
  });

  it('does not close a step-up the member left the app to approve (Approve with Responder)', () => {
    openStepUpPrompt();
    __setAppState('background');
    expect(dataProtectionStore.getState().isPromptOpen).toBe(true);
  });

  it('on Android only a longer stay: any activity over the app reads as background there', () => {
    __setPlatformOS('android');
    const now = jest.spyOn(Date, 'now');
    const start = 1_800_000_000_000;
    now.mockReturnValue(start);
    __setAppState('background');
    now.mockReturnValue(start + ANDROID_BACKGROUND_GRACE_MS - 1);
    __setAppState('active');
    expect(held()).toBe(true);

    __setAppState('background');
    now.mockReturnValue(start + 2 * ANDROID_BACKGROUND_GRACE_MS);
    __setAppState('active');
    expect(held()).toBe(false);
  });

  it('not a hidden browser tab, which React Native Web reports as background', () => {
    __setPlatformOS('web');
    __setAppState('background');
    expect(held()).toBe(true);
  });
});
