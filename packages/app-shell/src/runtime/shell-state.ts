import type { GetConfigResultData } from '@resgrid/models';
import type { ModeType } from '@resgrid/ui';
import { create } from 'zustand';

/**
 * The shell's own state. Device preferences are read from the frozen legacy keys at startup (`SELECTED_THEME`,
 * `IS_FIRST_TIME`); the rest is session state the gate, header and providers render from.
 */
export interface ShellState {
  /** GluestackUIProvider mode; `system` until storage is open. */
  themeMode: ModeType;
  /** Null until storage is open (the gate is still loading then). */
  onboardingRequired: boolean | null;
  /** The app-access check signed the member out; the gate shows the denial until it is dismissed. */
  accessDeniedNotice: boolean;
  /** No connection (NetInfo / navigator.onLine). */
  isOffline: boolean;
  /** Outbox items not yet delivered for this session ("N changes waiting"). */
  unsentChanges: number;
  /**
   * Queued changes only the user can move on: refused by the server, or (while online) waiting for the user to confirm
   * sending them. The one sync state that gets a toast.
   */
  changesNeedingAttention: number;
  /**
   * `Config/GetConfig` for the signed-in department (EventingUrl, Novu, web push, location thresholds). Interim home:
   * the shared config store belongs in @resgrid/data (persisted `core-storage`).
   */
  departmentConfig: GetConfigResultData | null;
  /** The session bootstrap reached its push step: the registration hook may register this device. */
  pushRegistrationArmed: boolean;
  /**
   * Menu groups the member opened (true) or closed (false), by id; one left alone is open while its section shows. Kept here
   * because the drawer unmounts the menu every time it closes.
   */
  menuGroupsOpen: Readonly<Record<string, boolean>>;
}

const INITIAL: ShellState = {
  themeMode: 'system',
  onboardingRequired: null,
  accessDeniedNotice: false,
  isOffline: false,
  unsentChanges: 0,
  changesNeedingAttention: 0,
  departmentConfig: null,
  pushRegistrationArmed: false,
  menuGroupsOpen: {},
};

export const useShellStore = create<ShellState>()(() => ({ ...INITIAL }));

export const getShellState = (): ShellState => useShellStore.getState();

export const setShellState = (patch: Partial<ShellState>): void => useShellStore.setState(patch);

/**
 * Session-scoped fields go back to their defaults on sign-out (device preferences and the connection state stay). The
 * sync counts are the ending session's: a held outbox keeps its writes, but they are no longer this user's to act on.
 */
export function resetShellSessionState(): void {
  useShellStore.setState({ departmentConfig: null, pushRegistrationArmed: false, unsentChanges: 0, changesNeedingAttention: 0, menuGroupsOpen: {} });
}

/** Test helper. Not for app code. */
export function resetShellStateForTests(): void {
  useShellStore.setState({ ...INITIAL });
}
