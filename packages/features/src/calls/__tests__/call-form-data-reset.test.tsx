import './test-setup';

import { type ApiContext, getNewCallData, getNewCallFieldPolicy } from '@resgrid/api';
import { setDataApiContext, usePersonnelStore, useUnitsStore } from '@resgrid/data';
import { defaultResetRegistry } from '@resgrid/offline';
import { act, renderHook } from '@testing-library/react-native';

import { useDispatchRecipients, useNewCallFieldPolicy } from '../hooks/use-call-form-data';

jest.mock('@resgrid/api', () => ({
  ...jest.requireActual('@resgrid/api'),
  getNewCallData: jest.fn(),
  getNewCallFieldPolicy: jest.fn(),
  getAllCallQuickTemplates: jest.fn(async () => ({ Status: 'success', Data: [] })),
}));

// SAFETY: the hooks read only the recipient lists and the rules.
const answerRecipients = (unit: string) => ({ Status: 'success', Data: { Personnel: [], Groups: [], Roles: [], Units: [{ UnitId: unit, Name: unit }] } }) as never;

// SAFETY: as above.
const answerPolicy = (key: string) => ({ Status: 'success', Data: { Rules: [{ Key: key, Visible: false, Required: false }] } }) as never;

const switchDepartment = () => act(async () => defaultResetRegistry.getStoreResets().get('features.call-form-data')?.('logout'));

describe('the call form’s session caches', () => {
  beforeEach(async () => {
    // SAFETY: the mocked endpoints never touch the context.
    setDataApiContext({} as ApiContext);
    usePersonnelStore.setState({ personnel: [], groups: [] });
    useUnitsStore.setState({ units: [] });
    await switchDepartment();
  });

  it('never offers the last department’s people, units or field rules after a reset', async () => {
    jest.mocked(getNewCallData).mockResolvedValue(answerRecipients('dept-1-engine'));
    jest.mocked(getNewCallFieldPolicy).mockResolvedValue(answerPolicy('address'));
    const first = await renderHook(() => ({ recipients: useDispatchRecipients(true).recipients, policy: useNewCallFieldPolicy() }));
    await act(async () => undefined);
    expect(first.result.current.recipients.units).toHaveLength(1);
    expect(first.result.current.policy.isVisible('address')).toBe(false);
    await first.unmount();

    await switchDepartment();
    jest.mocked(getNewCallData).mockRejectedValue(new Error('offline'));
    jest.mocked(getNewCallFieldPolicy).mockRejectedValue(new Error('offline'));
    const second = await renderHook(() => ({ recipients: useDispatchRecipients(true).recipients, policy: useNewCallFieldPolicy() }));
    await act(async () => undefined);
    expect(second.result.current.recipients.units).toEqual([]);
    expect(second.result.current.policy.isVisible('address')).toBe(true);
  });

  it('drops an answer asked for before the reset', async () => {
    let answer: (value: never) => void = () => undefined;
    jest.mocked(getNewCallFieldPolicy).mockRejectedValue(new Error('offline'));
    jest.mocked(getNewCallData).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    const first = await renderHook(() => useDispatchRecipients(true));
    await switchDepartment();
    await act(async () => answer(answerRecipients('dept-1-engine')));
    await first.unmount();

    jest.mocked(getNewCallData).mockRejectedValue(new Error('offline'));
    const second = await renderHook(() => useDispatchRecipients(true));
    expect(second.result.current.recipients.units).toEqual([]);
  });
});
