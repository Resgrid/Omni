import '../../status/__tests__/test-setup';

import { dataProtectionStore, ProtectedFieldIds, useAuthStore } from '@resgrid/auth';
import { useCallDetailStore } from '@resgrid/data';
import { CallNoteResultData, type LocationHistoryData } from '@resgrid/models';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { CallRevealBar } from '../../calls/components/detail/call-reveal-bar';
import { ProtectedRevealBar } from '../components/protected-reveal-bar';
import { ProtectedText } from '../components/protected-text';
import { StepUpPrompt } from '../components/step-up-prompt';
import { displayableValue, withoutRedacted } from '../lib/redaction';

const mockEnsureGrant = jest.fn();
const mockOpenStepUpPrompt = jest.fn();
const mockVerifyStepUpOtp = jest.fn();

jest.mock('@resgrid/auth', () => {
  const actual = jest.requireActual('@resgrid/auth');

  return {
    ...actual,
    ensureGrant: () => mockEnsureGrant(),
    openStepUpPrompt: () => mockOpenStepUpPrompt(),
    verifyStepUpOtp: (code: string) => mockVerifyStepUpOtp(code),
    loadStepUpMethods: jest.fn(async () => undefined),
  };
});

const enableProtection = () =>
  dataProtectionStore.setState({ capabilities: { isProtectionEnabled: true, stepUpWindowMinutes: 10, isDepartmentLocked: false, lockReason: null }, grantToken: null, stepUpExpiresAt: null, lastError: null });

const liveGrant = () => ({ grantToken: 'grant', stepUpExpiresAt: Date.now() + 60_000 });

beforeEach(() => {
  mockEnsureGrant.mockReset();
  mockOpenStepUpPrompt.mockReset();
  mockVerifyStepUpOtp.mockReset();
  dataProtectionStore.setState({ capabilities: null, grantToken: null, stepUpExpiresAt: null, lastError: null, stepUpMethods: null, isVerifying: false, isRequestingGrant: false });
});

describe('ProtectedText', () => {
  it('shows the protected label instead of the REDACTED sentinel', async () => {
    await render(<ProtectedText value="REDACTED" fieldId={ProtectedFieldIds.contactEmail} />);
    expect(screen.queryByText('REDACTED')).toBeNull();
    expect(screen.getByText('data_protection.protected_value')).toBeTruthy();
  });

  it('trusts the RedactedFields list over the sentinel', async () => {
    // A member may type "REDACTED" into a note: with a list that does not name the field it is data.
    const { rerender } = await render(<ProtectedText value="REDACTED" fieldId={ProtectedFieldIds.callNotes} redactedFields={[]} />);
    expect(screen.getByText('REDACTED')).toBeTruthy();

    await rerender(<ProtectedText value="Jane" fieldId={ProtectedFieldIds.contactFirstName} redactedFields={['Contacts.FirstName']} />);
    expect(screen.queryByText('Jane')).toBeNull();
    expect(screen.getByTestId(`protected-field-${ProtectedFieldIds.contactFirstName}`)).toBeTruthy();
  });

  it('strips withheld values from records', () => {
    expect(withoutRedacted({ Email: 'REDACTED', Name: 'Acme' })).toEqual({ Email: undefined, Name: 'Acme', WithheldFields: ['Email'] });
    expect(displayableValue('REDACTED')).toBeNull();
    expect(displayableValue('555-1234', ProtectedFieldIds.contactCellPhone, [])).toBe('555-1234');
  });
});

describe('ProtectedRevealBar', () => {
  it('renders nothing when the department is not protected', async () => {
    await render(<ProtectedRevealBar onRefresh={jest.fn()} />);
    expect(screen.queryByTestId('protected-reveal-bar')).toBeNull();
  });

  it('re-reads the screen once a grant is obtained silently', async () => {
    enableProtection();
    mockEnsureGrant.mockImplementationOnce(async () => {
      dataProtectionStore.setState(liveGrant());

      return 'granted';
    });
    const onRefresh = jest.fn();
    await render(<ProtectedRevealBar onRefresh={onRefresh} />);

    await fireEvent.press(screen.getByTestId('protected-reveal-button'));
    await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
    expect(mockOpenStepUpPrompt).not.toHaveBeenCalled();
  });

  it('opens the step-up prompt when a second factor is required', async () => {
    enableProtection();
    mockEnsureGrant.mockResolvedValueOnce('step_up_required');
    await render(<ProtectedRevealBar onRefresh={jest.fn()} />);

    await fireEvent.press(screen.getByTestId('protected-reveal-button'));
    await waitFor(() => expect(mockOpenStepUpPrompt).toHaveBeenCalled());
  });

  it('conceals and re-reads without the grant', async () => {
    enableProtection();
    useAuthStore.setState({ status: 'signedIn' });
    dataProtectionStore.setState({ grantToken: 'grant', stepUpExpiresAt: Date.now() + 60_000 });
    const onRefresh = jest.fn();
    await render(<ProtectedRevealBar onRefresh={onRefresh} />);

    await fireEvent.press(screen.getByTestId('protected-conceal-button'));
    await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
    expect(dataProtectionStore.getState().grantToken).toBeNull();
  });
});

describe('a grant that comes or goes while a screen is open', () => {
  const openScreen = async (): Promise<jest.Mock> => {
    const onRefresh = jest.fn();
    await render(<ProtectedRevealBar onRefresh={onRefresh} />);

    return onRefresh;
  };

  const change = (state: Partial<ReturnType<typeof dataProtectionStore.getState>>) => act(async () => dataProtectionStore.setState(state));

  beforeEach(() => {
    enableProtection();
    useAuthStore.setState({ status: 'signedIn' });
  });

  it('re-reads once when the step-up prompt brings the grant, and once when it expires or a lock takes it', async () => {
    const onRefresh = await openScreen();
    await change(liveGrant());
    expect(onRefresh).toHaveBeenCalledTimes(1);
    await change({ grantToken: null, stepUpExpiresAt: null });
    expect(onRefresh).toHaveBeenCalledTimes(2);
  });

  it('re-reads nothing after a sign-out', async () => {
    dataProtectionStore.setState(liveGrant());
    const onRefresh = await openScreen();
    useAuthStore.setState({ status: 'signedOut' });
    await change({ grantToken: null, stepUpExpiresAt: null });
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('waits for the return when leaving the app took it: a request from the background may never finish', async () => {
    dataProtectionStore.setState(liveGrant());
    const onRefresh = await openScreen();
    const listeners: ((state: AppStateStatus) => void)[] = [];

    const subscribe = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
      listeners.push(listener);

      return { remove: jest.fn() };
    });

    const before = AppState.currentState;
    AppState.currentState = 'background';
    await change({ grantToken: null, stepUpExpiresAt: null });
    expect(onRefresh).not.toHaveBeenCalled();
    AppState.currentState = 'active';
    await act(async () => listeners.forEach((listener) => listener('active')));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    AppState.currentState = before;
    subscribe.mockRestore();
  });

  it('re-reads every loaded part of a call, whichever tab is open', async () => {
    const reads = {
      fetchCallDetail: jest.fn(),
      fetchCallNotes: jest.fn(),
      fetchCallSiteInfo: jest.fn(),
      fetchCallLocationHistory: jest.fn(),
      fetchCallFiles: jest.fn(),
      fetchCallImages: jest.fn(),
      fetchCallAudio: jest.fn(),
    };

    const history: LocationHistoryData = { AddressMatchingAvailable: true, IndexComplete: true, HasMore: false, IsProtected: true, Calls: [] };
    const before = useCallDetailStore.getState();
    useCallDetailStore.setState({
      ...reads,
      details: {
        '7': { call: null, extraData: null, notes: [new CallNoteResultData()], images: null, files: null, audio: null, siteInfo: { CallId: '7', IsProtected: true, Contacts: [] }, locationHistory: history, fetchedAt: 1 },
      },
    });
    await render(<CallRevealBar callId="7" />);
    await change(liveGrant());

    for (const read of [reads.fetchCallDetail, reads.fetchCallNotes, reads.fetchCallSiteInfo, reads.fetchCallLocationHistory]) {
      expect(read).toHaveBeenCalledTimes(1);
      expect(read).toHaveBeenCalledWith('7', { bypassCache: true });
    }

    expect(reads.fetchCallFiles).not.toHaveBeenCalled();
    useCallDetailStore.setState(before, true);
  });
});

describe('StepUpPrompt', () => {
  const q = { includeHiddenElements: true } as const;

  it('verifies the code, clears it and closes on success', async () => {
    mockVerifyStepUpOtp.mockResolvedValueOnce(true);
    const onClose = jest.fn();
    const onVerified = jest.fn();
    await render(<StepUpPrompt isOpen onClose={onClose} onVerified={onVerified} />);

    await fireEvent.changeText(screen.getByTestId('step-up-code-input', q), ' 123456 ');
    await fireEvent.press(screen.getByTestId('step-up-submit', q));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockVerifyStepUpOtp).toHaveBeenCalledWith('123456');
    expect(onVerified).toHaveBeenCalled();
  });

  it('shows the translated error for an invalid code', async () => {
    dataProtectionStore.setState({ lastError: 'invalid_totp' });
    await render(<StepUpPrompt isOpen onClose={jest.fn()} />);
    expect(screen.getByTestId('step-up-error', q)).toHaveTextContent('data_protection.step_up_invalid_code');
  });

  it('says so when none of the member methods works on this device (a passkey in the desktop app)', async () => {
    // loadStepUpMethods drops a passkey this device cannot use; nothing is left.
    dataProtectionStore.setState({ stepUpMethods: [] });
    await render(<StepUpPrompt isOpen onClose={jest.fn()} />);
    expect(screen.getByTestId('step-up-no-method', q)).toHaveTextContent('mfa.errors.no_method_here');
    expect(screen.queryByTestId('step-up-code-input', q)).toBeNull();
  });

  it('shows no such message while the methods load, offering the code', async () => {
    await render(<StepUpPrompt isOpen onClose={jest.fn()} />);
    expect(screen.queryByTestId('step-up-no-method', q)).toBeNull();
    expect(screen.getByTestId('step-up-code-input', q)).toBeTruthy();
  });
});
