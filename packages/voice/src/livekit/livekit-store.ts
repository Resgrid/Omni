import { canConnectToVoiceSession, getDepartmentVoiceSettings } from '@resgrid/api';
import { logger } from '@resgrid/core';
import { FOREGROUND_TIMED_OUT, settleWithinForeground } from '@resgrid/core/lifecycle/foreground-timeout';
import type { DepartmentVoiceChannelResultData } from '@resgrid/models';
import type { DisconnectReason, Participant, Room } from 'livekit-client';
import { Platform } from 'react-native';
import { create } from 'zustand';

import { resolveAudioRouteTarget } from '../audio/audio-route';
import { applyAudioRouting, releaseRecordingSession, startAudioSession, stopAudioSession } from '../audio/audio-session';
import { voiceSounds } from '../audio/voice-sounds';
import { useBluetoothAudioStore } from '../bluetooth/bluetooth-audio-store';
import { getBluetoothAudioService } from '../bluetooth/bluetooth-service';
import { getCallKeepService } from '../callkeep/callkeep-service';
import { getVoiceCapabilities } from '../capabilities';
import { getHeadsetButtonService } from '../headset/headset-button-service';
import { type PttInputSource, registerMicrophoneController } from '../ptt/microphone-controller';
import { getVoiceRuntime } from '../runtime';
import { createDeadline, type Deadline, delay, errorMessage, errorName, VoiceTimeoutError, withTimeout } from '../util/async';
import { isVoiceOnline, type NetworkEvent, reconnectDelayMs, subscribeNetworkEvents } from '../util/network';
import { getLiveKitClient, loadLiveKitClient } from './livekit-client';
import { ensureMicrophonePermission, type MicrophonePermissionResult } from './microphone-permission';
import { attachRemoteAudio } from './remote-audio';
import { type VoiceError, voiceFail, voiceOk, type VoiceResult } from './types';

export type VoiceChannel = DepartmentVoiceChannelResultData;

/**
 * A connect is abandoned (isConnecting reset) when it has not committed a room this long after the microphone answer,
 * so the UI never sticks on "Connecting…". The member's answer is not timed by it (`PERMISSION_TIMEOUT_MS` is), nor is
 * anything after the commit (`POST_CONNECT_STEP_TIMEOUT_MS` bounds those steps). An automatic rejoin is timed from its
 * start: it may run with the app in the background, where the microphone wait never times out.
 */
export const CONNECT_OVERALL_TIMEOUT_MS = 30_000;
export const ROOM_CONNECT_TIMEOUT_MS = 15_000;

/**
 * How long each native step after the commit (initial mute, audio routing, connect sound, foreground service, the
 * CallKeep call) may take: one that never settles is logged and passed over, so the join cannot stay pending on it.
 * The phone-permission prompt is the member's to answer and is not bounded by it (CallKeep caps it while in front).
 */
export const POST_CONNECT_STEP_TIMEOUT_MS = 5_000;

/**
 * Counts only while the app is in front (`settleWithinForeground`): Android's microphone prompt puts the app in the
 * background, so a member who takes their time answering is not told the join failed. On web the browser's prompt
 * leaves the page in front: while the member may be answering it (microphone undecided, or the page without focus) the
 * limit is `BROWSER_PROMPT_TIMEOUT_MS` instead. It exists for a request that never settles.
 */
export const PERMISSION_TIMEOUT_MS = 10_000;
export const AUDIO_SESSION_TIMEOUT_MS = 10_000;

/** CallKit mute actions this soon after a local change are echoes of it (Responder oscillation fix). */
export const CALLKEEP_MUTE_DEBOUNCE_MS = 500;

/** Let the disconnect chime play before CallKit tears the iOS audio session down (Responder). */
export const IOS_DISCONNECT_SOUND_DELAY_MS = 800;

/** Waits between automatic rejoins once LiveKit gave up on a dropped channel: quick at first, then easing off. */
export const REJOIN_DELAYS_MS: readonly number[] = [1_000, 2_000, 4_000, 8_000, 15_000, 30_000];

/** Rejoins before the channel is left for good (about ten minutes); attempts are not spent while the device is offline. */
export const MAX_REJOIN_ATTEMPTS = 25;

/**
 * After the system ends the channel's call, wait this long before deciding what it was: a cellular call answered with
 * "End & Accept", or an emergency call (Android ends self-managed calls to place one), shows up on the device by then.
 */
export const SYSTEM_CALL_END_SETTLE_MS = 400;

export interface LiveKitState {
  isConnected: boolean;
  isConnecting: boolean;
  isReconnecting: boolean;
  currentRoom: Room | null;
  currentRoomInfo: VoiceChannel | null;
  /** The last channel joined; `reconnect()` rejoins it after an unexpected drop. */
  lastRoomInfo: VoiceChannel | null;
  /** The local participant is an active speaker. */
  isTalking: boolean;
  /** Identities of the participants currently speaking (remote included). */
  activeSpeakerIdentities: string[];
  /** Transmitting: the local microphone is published and unmuted. */
  isMicrophoneEnabled: boolean;
  lastLocalMuteChangeTimestamp: number;

  isVoiceEnabled: boolean;
  voipServerWebsocketSslAddress: string;
  callerIdName: string;
  canConnectApiToken: string;
  canConnectToVoiceSession: boolean;
  availableRooms: VoiceChannel[];
  selectedRoomId: string | null;
  isLoadingSettings: boolean;
  settingsLoaded: boolean;
  settingsError: VoiceError | null;
  lastError: VoiceError | null;
  isBottomSheetVisible: boolean;

  fetchVoiceSettings: (options?: { forceRefresh?: boolean }) => Promise<VoiceResult>;
  fetchCanConnectToVoice: () => Promise<boolean>;
  selectRoom: (room: VoiceChannel | null) => void;
  setIsBottomSheetVisible: (visible: boolean) => void;
  clearError: () => void;
  ensureMicrophonePermission: () => Promise<MicrophonePermissionResult>;
  /** Join a channel (switching from the current one). `token` defaults to the channel's own token. */
  connectToRoom: (roomInfo: VoiceChannel, token?: string) => Promise<VoiceResult>;
  /** Rejoin the last channel (after an unexpected drop), with refreshed settings and token. */
  reconnect: () => Promise<VoiceResult>;
  disconnectFromRoom: () => Promise<void>;
  setMicrophoneEnabled: (enabled: boolean, source?: PttInputSource) => Promise<void>;
  toggleMicrophone: (source?: PttInputSource) => Promise<void>;
  /** Press-and-hold: start transmitting. */
  startTransmitting: (source?: PttInputSource) => Promise<void>;
  /** Press-and-hold: stop transmitting. */
  stopTransmitting: (source?: PttInputSource) => Promise<void>;
  /** Logout / department switch: leave the channel and forget department voice settings. */
  reset: () => Promise<void>;
}

type LiveKitData = Omit<
  LiveKitState,
  | 'fetchVoiceSettings'
  | 'fetchCanConnectToVoice'
  | 'selectRoom'
  | 'setIsBottomSheetVisible'
  | 'clearError'
  | 'ensureMicrophonePermission'
  | 'connectToRoom'
  | 'reconnect'
  | 'disconnectFromRoom'
  | 'setMicrophoneEnabled'
  | 'toggleMicrophone'
  | 'startTransmitting'
  | 'stopTransmitting'
  | 'reset'
>;

export const createInitialLiveKitState = (): LiveKitData => ({
  isConnected: false,
  isConnecting: false,
  isReconnecting: false,
  currentRoom: null,
  currentRoomInfo: null,
  lastRoomInfo: null,
  isTalking: false,
  activeSpeakerIdentities: [],
  isMicrophoneEnabled: false,
  lastLocalMuteChangeTimestamp: 0,
  isVoiceEnabled: false,
  voipServerWebsocketSslAddress: '',
  callerIdName: '',
  canConnectApiToken: '',
  canConnectToVoiceSession: false,
  availableRooms: [],
  selectedRoomId: null,
  isLoadingSettings: false,
  settingsLoaded: false,
  settingsError: null,
  lastError: null,
  isBottomSheetVisible: false,
});

const DISCONNECTED_STATE = { isConnected: false, isReconnecting: false, currentRoom: null, currentRoomInfo: null, isMicrophoneEnabled: false, isTalking: false, activeSpeakerIdentities: [] as string[] };

/**
 * Every connect attempt gets a generation. Disconnecting, a newer attempt or the overall timeout bumps it, and an attempt
 * that resumes with a stale generation tears down the room it created instead of committing it: a late connect from a
 * previous room can never overwrite the current session (room-switch race fix).
 */
let connectGeneration = 0;

/** Detaches the committed room's web <audio> elements (no-op on native). */
let detachRemoteAudio: (() => void) | null = null;

/**
 * Automatic rejoin. While the member has a channel joined (and has not left it), a drop that LiveKit could not recover
 * itself is rejoined with backoff — at once when the network comes back or changes. The background session stays up
 * meanwhile: the CallKit call (iOS keeps the app running), the Android foreground service (a microphone service cannot be
 * started again from the background), headset monitoring and the audio session.
 */
let rejoinChannel: VoiceChannel | null = null;
let rejoinAttempt = 0;
let rejoinTimer: ReturnType<typeof setTimeout> | null = null;
let rejoinAwaitingNetwork = false;
let unsubscribeNetwork: (() => void) | null = null;

/** The Android voice foreground service is up (started once per session, kept across rejoins). */
let foregroundServiceRunning = false;

/** A microphone change LiveKit has not settled yet, and the state asked for since (the newest press or release wins). */
interface MicrophoneChange {
  room: Room;
  wanted: boolean;
  source: PttInputSource;
  settled: Promise<boolean | null>;
}

let microphoneChange: MicrophoneChange | null = null;

/**
 * Whether the microphone is, or is about to be, open. LiveKit's own flag stays false while the first press still publishes
 * the track, so a release (or a mute from the system call) read against it alone would look already done and the
 * microphone would open afterwards with nobody holding the button.
 */
const isMicrophoneWanted = (room: Room): boolean => (microphoneChange?.room === room ? microphoneChange.wanted : room.localParticipant.isMicrophoneEnabled);

/** Leaving a channel, until its audio session, system call and foreground service are down. A join waits for it. */
let teardown: Promise<void> | null = null;

const routeTarget = () => {
  const { connectedDevice, selectedAudioDevices } = useBluetoothAudioStore.getState();

  return resolveAudioRouteTarget({ connectedDevice, speaker: selectedAudioDevices.speaker });
};

const quietly = async (label: string, work: () => Promise<unknown> | unknown): Promise<void> => {
  try {
    await work();
  } catch (error) {
    logger.warn({ message: `${label} failed`, context: { error } });
  }
};

/** `quietly` for a post-connect native step: one that has not settled after POST_CONNECT_STEP_TIMEOUT_MS is passed over. */
const boundedQuietly = <T>(label: string, work: () => Promise<T> | T): Promise<void> => quietly(label, () => withTimeout(Promise.resolve().then(work), POST_CONNECT_STEP_TIMEOUT_MS, label));

const microphoneError = (error: unknown): VoiceError => {
  const name = errorName(error) ?? '';
  const message = errorMessage(error);

  if (name === 'NotAllowedError' || /permission/i.test(message)) return { code: 'permission_denied', message, canAskAgain: false };

  if (name === 'NotFoundError' || /device not found/i.test(message)) return { code: 'microphone_unavailable', message };

  return { code: 'microphone_failed', message };
};

/**
 * LiveKit push-to-talk (omni-plan §7.8): Unit's store as the base — Android routing through InCallAudioModule, the
 * room-switch race fix, guarded post-connect steps, unexpected-drop cleanup — plus Responder's CallKeep mute sync
 * (both directions, debounced), headset-button PTT and recording-session release, and Dispatch's web pieces (remote
 * audio elements, browser microphone permission, listener stripping on teardown).
 */
export const useLiveKitStore = create<LiveKitState>((set, get) => {
  const currentRoomIs = (room: Room): boolean => get().currentRoom === room;

  /** Intentional teardown of a room: mark it gone first so its Disconnected event is not treated as a drop. */
  const leaveRoom = async (room: Room): Promise<void> => {
    set(DISCONNECTED_STATE);
    detachRemoteAudio?.();
    detachRemoteAudio = null;
    room.removeAllListeners();
    await room.disconnect();
  };

  /**
   * Applies the newest wanted microphone state, one change at a time. Resolves to the state it settled on, or null when
   * nothing was applied (it failed, or the channel was left meanwhile).
   */
  const settleMicrophone = async (change: MicrophoneChange): Promise<boolean | null> => {
    const { room } = change;

    for (;;) {
      const target = change.wanted;

      try {
        await room.localParticipant.setMicrophoneEnabled(target);

        if (!currentRoomIs(room)) return null;
        set({ isMicrophoneEnabled: target, lastLocalMuteChangeTimestamp: Date.now() });
      } catch (error) {
        logger.error({ message: 'Failed to change microphone state', context: { enabled: target, source: change.source, error } });

        if (!currentRoomIs(room)) return null;
        set({ lastError: microphoneError(error) });

        // Asked for the other state meanwhile, and it already holds (a release after a press that could not open it).
        if (change.wanted === target || room.localParticipant.isMicrophoneEnabled === change.wanted) return null;
        continue;
      }

      if (change.wanted !== target) continue;

      // App → CallKit (not for changes CallKit itself asked for).
      if (change.source !== 'callkeep') void quietly('CallKeep setMuted', () => getCallKeepService().setMuted(!target));

      return target;
    }
  };

  /** Everything a channel kept up, taken down in order. Every step is bounded, so a join waiting for it always goes on. */
  const tearDownChannel = async (room: Room | null): Promise<void> => {
    const callKeep = getCallKeepService();
    getHeadsetButtonService().stopMonitoring('livekit');

    // Marked gone at once; only the wait for the server is bounded.
    const leaving = room ? leaveRoom(room) : null;
    set(DISCONNECTED_STATE);
    await boundedQuietly('Room disconnect', () => leaving);

    await boundedQuietly('Disconnect sound', () => voiceSounds.play('disconnectedFromAudioRoom'));

    if (Platform.OS === 'ios' && callKeep.isEnabled) await delay(IOS_DISCONNECT_SOUND_DELAY_MS);

    if (Platform.OS !== 'web') await boundedQuietly('Stop audio session', () => stopAudioSession());
    await boundedQuietly('CallKeep endCall', () => callKeep.endCall());
    callKeep.setMuteStateCallback(null);
    callKeep.setEndCallCallback(null);

    if (Platform.OS === 'android') {
      foregroundServiceRunning = false;
      await boundedQuietly('Stop voice foreground service', () => getVoiceRuntime().foregroundService?.stop());
    }

    if (Platform.OS !== 'web') await boundedQuietly('Release recording session', () => releaseRecordingSession());
  };

  const clearRejoinTimer = (): void => {
    if (rejoinTimer) clearTimeout(rejoinTimer);
    rejoinTimer = null;
  };

  /** The member left (or the session ended): no more automatic rejoins. */
  const stopAutoRejoin = (): void => {
    clearRejoinTimer();
    rejoinChannel = null;
    rejoinAttempt = 0;
    rejoinAwaitingNetwork = false;
    unsubscribeNetwork?.();
    unsubscribeNetwork = null;
  };

  /** Ends what keeps voice alive in the background, after a drop that will not be rejoined. */
  const endBackgroundSession = (): void => {
    stopAutoRejoin();
    const callKeep = getCallKeepService();
    callKeep.setMuteStateCallback(null);
    callKeep.setEndCallCallback(null);
    void quietly('CallKeep endCall after drop', () => callKeep.endCall());
    getHeadsetButtonService().stopMonitoring('livekit');

    if (Platform.OS === 'android') {
      foregroundServiceRunning = false;
      void quietly('Stop foreground service after drop', () => getVoiceRuntime().foregroundService?.stop());
    }

    void quietly('Stop audio session after drop', () => stopAudioSession());
  };

  /** Drops the server meant (kicked, room closed, the same identity joined elsewhere): rejoining would fight it. */
  const isPermanentDisconnect = (reason: DisconnectReason | undefined): boolean => {
    if (reason === undefined) return false;
    const { DisconnectReason: Reason } = getLiveKitClient();

    return [Reason.CLIENT_INITIATED, Reason.DUPLICATE_IDENTITY, Reason.PARTICIPANT_REMOVED, Reason.ROOM_DELETED, Reason.ROOM_CLOSED, Reason.USER_REJECTED].includes(reason);
  };

  const giveUpRejoin = (roomInfo: VoiceChannel): void => {
    logger.error({ message: 'Voice channel could not be rejoined; leaving it', context: { roomName: roomInfo.Name, attempts: rejoinAttempt } });
    endBackgroundSession();
    set({ ...DISCONNECTED_STATE, lastError: { code: 'disconnected', roomName: roomInfo.Name } });
  };

  const scheduleRejoin = (roomInfo: VoiceChannel, reason: string): void => {
    if (rejoinChannel?.Id !== roomInfo.Id || rejoinTimer || rejoinAwaitingNetwork) return;

    if (rejoinAttempt >= MAX_REJOIN_ATTEMPTS) {
      giveUpRejoin(roomInfo);

      return;
    }

    set({ isReconnecting: true });

    if (!isVoiceOnline()) {
      rejoinAwaitingNetwork = true;
      logger.info({ message: 'Voice channel dropped while offline; rejoining when the network is back', context: { roomName: roomInfo.Name } });

      return;
    }

    const wait = reconnectDelayMs(rejoinAttempt, REJOIN_DELAYS_MS);
    rejoinAttempt++;
    logger.warn({ message: 'Rejoining voice channel', context: { roomName: roomInfo.Name, attempt: rejoinAttempt, delay: wait, reason } });
    rejoinTimer = setTimeout(() => void rejoinNow(), wait);
  };

  const rejoinNow = async (): Promise<void> => {
    clearRejoinTimer();
    rejoinAwaitingNetwork = false;
    const target = rejoinChannel;

    if (!target || get().currentRoom || get().isConnecting) return;
    // Channel tokens expire: fetch fresh ones (offline or failing, the last token is tried anyway).
    await quietly('Refresh voice settings before rejoining', () => get().fetchVoiceSettings({ forceRefresh: true }));

    if (rejoinChannel?.Id !== target.Id) return;
    const fresh = get().availableRooms.find((room) => room.Id === target.Id) ?? target;
    const result = await connect(fresh, fresh.Token, true);

    if (result.ok) {
      logger.info({ message: 'Voice channel rejoined', context: { roomName: fresh.Name, attempts: rejoinAttempt } });
      rejoinAttempt = 0;

      return;
    }

    if (result.error.code !== 'cancelled') scheduleRejoin(target, result.error.code);
  };

  const handleNetworkEvent = (event: NetworkEvent): void => {
    // Connected: LiveKit's own resume / reconnect handles a handover. Waiting to rejoin: go now.
    if (!rejoinChannel || get().currentRoom || !(rejoinTimer || rejoinAwaitingNetwork)) return;
    logger.info({ message: 'Network is back; rejoining voice channel now', context: { roomName: rejoinChannel.Name, event } });
    void rejoinNow();
  };

  /**
   * The system ended the channel's call while the member is still in the channel. During a call, iOS (CallKit) and
   * Android (Telecom) turn the call button of wired and Bluetooth earbuds — and an AirPods double press — into "hang up",
   * so with headset PTT on that is a press to talk: the channel stays, the call is started again (it is what lets the
   * microphone work in the background) and transmitting toggles. AirPods Pro / 3 / 4 / Max send "mute" instead, handled
   * by the mute callback. The channel is left as before when another phone call took over (cellular or emergency: talk
   * must never open over it), when headset PTT is off, or when the call cannot be started again.
   */
  const handleSystemEndCall = async (endedCallUUID: string): Promise<void> => {
    const channel = rejoinChannel;

    if (!channel) return;
    const capabilities = getVoiceCapabilities();
    const settings = useBluetoothAudioStore.getState().mediaButtonPTTSettings;

    if (!capabilities.headsetButtonPtt || !settings.enabled) {
      await get().disconnectFromRoom();

      return;
    }

    const callKeep = getCallKeepService();
    const room = get().currentRoom;
    const wasTransmitting = room ? isMicrophoneWanted(room) : false;

    // Stopping never waits: the microphone closes at once.
    if (room && wasTransmitting) await get().setMicrophoneEnabled(false, 'headset');
    await delay(SYSTEM_CALL_END_SETTLE_MS);

    if (rejoinChannel?.Id !== channel.Id) return;

    if (await callKeep.isAnotherCallActive(endedCallUUID)) {
      logger.info({ message: 'Another phone call ended the voice channel call; leaving the channel', context: { roomName: channel.Name } });
      await get().disconnectFromRoom();

      return;
    }

    try {
      await callKeep.startCall(channel.Name || 'Voice Channel');
    } catch (error) {
      logger.warn({ message: 'Voice channel call could not be started again; leaving the channel', context: { roomName: channel.Name, error } });
      await get().disconnectFromRoom();

      return;
    }

    if (rejoinChannel?.Id !== channel.Id) {
      await quietly('CallKeep endCall after leaving', () => callKeep.endCall());

      return;
    }

    const current = get().currentRoom;

    // Rejoining (no room yet) or a press that stopped talking: the call is back, muted.
    if (!current || wasTransmitting) {
      await quietly('CallKeep setMuted after a headset press', () => callKeep.setMuted(true));

      return;
    }

    logger.info({ message: 'Headset call button: talking', context: { roomName: channel.Name } });
    await get().setMicrophoneEnabled(true, 'headset');
  };

  const handleUnexpectedDisconnect = (room: Room, roomInfo: VoiceChannel, reason: DisconnectReason | undefined): void => {
    detachRemoteAudio?.();
    detachRemoteAudio = null;
    room.removeAllListeners();

    if (rejoinChannel?.Id === roomInfo.Id && !isPermanentDisconnect(reason)) {
      logger.warn({ message: 'Voice channel dropped; rejoining it', context: { roomName: roomInfo.Name, reason } });
      const callKeep = getCallKeepService();
      callKeep.setMuteStateCallback(null);
      callKeep.setEndCallCallback((callUUID) => void handleSystemEndCall(callUUID));
      set({ ...DISCONNECTED_STATE, isReconnecting: true, currentRoomInfo: roomInfo });
      scheduleRejoin(roomInfo, 'dropped');

      return;
    }

    logger.warn({ message: 'Voice channel dropped unexpectedly; resetting call state', context: { roomName: roomInfo.Name, reason } });
    endBackgroundSession();
    set({ ...DISCONNECTED_STATE, lastError: { code: 'disconnected', roomName: roomInfo.Name } });
  };

  const bindRoomEvents = (room: Room, roomInfo: VoiceChannel): void => {
    const { RoomEvent } = getLiveKitClient();
    room.on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => {
      if (!currentRoomIs(room)) return;
      set({ isTalking: speakers.some((speaker) => speaker.sid === room.localParticipant.sid), activeSpeakerIdentities: speakers.map((speaker) => speaker.identity) });
    });
    room.on(RoomEvent.Reconnecting, () => {
      if (!currentRoomIs(room)) return;
      logger.warn({ message: 'Voice channel connection lost; LiveKit is reconnecting', context: { roomName: roomInfo.Name } });
      set({ isReconnecting: true });
    });
    room.on(RoomEvent.Reconnected, () => {
      if (!currentRoomIs(room)) return;
      logger.info({ message: 'Voice channel reconnected', context: { roomName: roomInfo.Name } });
      set({ isReconnecting: false, isMicrophoneEnabled: room.localParticipant.isMicrophoneEnabled });
      void applyAudioRouting(routeTarget());
      getBluetoothAudioService()?.ensurePttInputMonitoring('livekit reconnected');
    });
    room.on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
      // Fired for drops and for intentional disconnects; intentional paths clear currentRoom first.
      if (!currentRoomIs(room) || !get().isConnected) return;
      handleUnexpectedDisconnect(room, roomInfo, reason);
    });
  };

  /**
   * Everything after the room is live. Each step is guarded: a failure must not report a connected room as failed, and
   * a native step that never settles must not keep the join pending (`POST_CONNECT_STEP_TIMEOUT_MS`).
   */
  const afterConnect = async (room: Room, roomInfo: VoiceChannel, rejoin: boolean): Promise<void> => {
    const capabilities = getVoiceCapabilities();
    const callKeep = getCallKeepService();
    const runtime = getVoiceRuntime();

    await boundedQuietly('Initial mute', async () => {
      await room.localParticipant.setMicrophoneEnabled(false);
      await room.localParticipant.setCameraEnabled(false);
    });

    if (callKeep.isEnabled) {
      // CallKit → app. Echoes of our own changes (within the debounce) and duplicates are dropped.
      callKeep.setMuteStateCallback((muted) => {
        const state = get();

        if (!currentRoomIs(room) || !state.isConnected) return;

        if (Date.now() - state.lastLocalMuteChangeTimestamp < CALLKEEP_MUTE_DEBOUNCE_MS) return;
        const shouldBeEnabled = !muted;

        if (isMicrophoneWanted(room) !== shouldBeEnabled) void state.setMicrophoneEnabled(shouldBeEnabled, 'callkeep');
      });
      callKeep.setEndCallCallback((callUUID) => {
        if (currentRoomIs(room)) void handleSystemEndCall(callUUID);
      });
    }

    await boundedQuietly('Audio routing', () => applyAudioRouting(routeTarget()));
    await boundedQuietly('Connect sound', () => voiceSounds.play('connectedToAudioRoom'));

    if (Platform.OS === 'android' && runtime.foregroundService && currentRoomIs(room) && !foregroundServiceRunning) {
      // A start that outlasts its bound still marks the service up once it lands.
      await boundedQuietly('Start voice foreground service', async () => {
        await runtime.foregroundService?.start();
        foregroundServiceRunning = true;
      });
    }

    if (callKeep.isEnabled && currentRoomIs(room) && rejoin && callKeep.isCallActiveNow()) {
      // Rejoined under the call kept up through the drop: just sync its mute state.
      await boundedQuietly('CallKeep setMuted after rejoin', () => callKeep.setMuted(!room.localParticipant.isMicrophoneEnabled));
    } else if (callKeep.isEnabled && currentRoomIs(room)) {
      // The phone-permission prompt waits for the member, unbounded here; the call itself is a bounded step.
      let hasPhonePermission = true;

      if (Platform.OS === 'android') {
        try {
          hasPhonePermission = await callKeep.requestPhonePermissions();
        } catch (error) {
          logger.warn({ message: 'CallKeep phone permissions failed', context: { error } });
          hasPhonePermission = false;
        }
      }

      if (hasPhonePermission && currentRoomIs(room)) {
        await boundedQuietly('Start CallKeep call', async () => {
          await callKeep.startCall(roomInfo.Name || 'Voice Channel');

          // The user may have left while CallKit was registering the call: never leave a dangling system call.
          if (!currentRoomIs(room)) await callKeep.endCall();
          else await callKeep.setMuted(!room.localParticipant.isMicrophoneEnabled);
        });
      }
    }

    if (capabilities.headsetButtonPtt && currentRoomIs(room)) getHeadsetButtonService().startMonitoring('livekit');
    getBluetoothAudioService()?.ensurePttInputMonitoring('livekit connected');
  };

  /**
   * `rejoin`: an automatic rejoin under the kept background session (its audio session stays up; failures stay quiet).
   * `overall` (`CONNECT_OVERALL_TIMEOUT_MS`) is started once the microphone is answered and stopped at the commit.
   */
  const runConnect = async (roomInfo: VoiceChannel, token: string, generation: number, rejoin: boolean, overall: Deadline): Promise<VoiceResult> => {
    const stale = (): boolean => generation !== connectGeneration;
    const cancelled = (): VoiceResult => voiceFail({ code: 'cancelled', roomName: roomInfo.Name });

    const failed = (error: VoiceError): VoiceResult => {
      if (!stale()) set(rejoin ? { isConnecting: false } : { isConnecting: false, lastError: error });

      return voiceFail(error);
    };

    let room: Room | null = null;
    let detachAudio: (() => void) | null = null;
    let audioSessionStarted = false;

    const discardRoom = async (): Promise<void> => {
      detachAudio?.();

      if (room) {
        room.removeAllListeners();
        await room.disconnect().catch(() => undefined);
      }

      if (audioSessionStarted) await stopAudioSession().catch(() => undefined);
    };

    try {
      const { voipServerWebsocketSslAddress: serverUrl } = get();

      if (!serverUrl) return failed({ code: 'no_server', roomName: roomInfo.Name });

      if (!token) return failed({ code: 'no_token', roomName: roomInfo.Name });

      const askedAt = Date.now();
      const permission = await settleWithinForeground(ensureMicrophonePermission(), PERMISSION_TIMEOUT_MS, 'microphone');

      // Reports the time it actually waited, which a prompt makes longer than the limit.
      if (permission === FOREGROUND_TIMED_OUT) throw new VoiceTimeoutError('microphone permission', Math.round((Date.now() - askedAt) / 1000) * 1000);
      overall.start();

      if (stale()) return cancelled();

      if (!permission.granted) return failed({ code: 'permission_denied', canAskAgain: permission.canAskAgain, roomName: roomInfo.Name });

      // The channel left a moment ago is still coming down: its audio session, system call and foreground service would
      // otherwise be stopped under this one.
      if (teardown) {
        await teardown;

        if (stale()) return cancelled();
      }

      getBluetoothAudioService()?.ensurePttInputMonitoring('livekit connect start');

      // Switching channels: leave the current room (CallKeep/FGS stay up for the new one).
      const previous = get().currentRoom;

      if (previous) await leaveRoom(previous);

      if (stale()) return cancelled();

      if (Platform.OS !== 'web' && !rejoin) {
        try {
          await withTimeout(startAudioSession(), AUDIO_SESSION_TIMEOUT_MS, 'AudioSession.startAudioSession');
          audioSessionStarted = true;
        } catch (error) {
          logger.warn({ message: 'Audio session did not start; connecting anyway', context: { error } });
        }
      }

      // livekit-client loads with the first connection (a separate chunk on web).
      const livekit = await loadLiveKitClient();

      if (stale()) {
        await discardRoom();

        return cancelled();
      }

      room = new livekit.Room();
      bindRoomEvents(room, roomInfo);
      detachAudio = attachRemoteAudio(room);

      await withTimeout(room.connect(serverUrl, token), ROOM_CONNECT_TIMEOUT_MS, 'room.connect');

      if (stale()) {
        // A disconnect or newer attempt won while this connect was in flight.
        await discardRoom();

        return cancelled();
      }

      overall.stop();
      detachRemoteAudio = detachAudio;
      set({
        currentRoom: room,
        currentRoomInfo: roomInfo,
        lastRoomInfo: roomInfo,
        selectedRoomId: roomInfo.Id,
        isConnected: true,
        isConnecting: false,
        isReconnecting: false,
        isMicrophoneEnabled: false,
        lastLocalMuteChangeTimestamp: Date.now(),
        lastError: null,
      });
      logger.info({ message: 'Voice channel connected', context: { roomName: roomInfo.Name, rejoin } });
      rejoinChannel = roomInfo;
      unsubscribeNetwork ??= subscribeNetworkEvents(handleNetworkEvent);

      await afterConnect(room, roomInfo, rejoin);

      return voiceOk;
    } catch (error) {
      logger.error({ message: 'Failed to connect to voice channel', context: { roomName: roomInfo.Name, error } });

      // No room yet (livekit-client failed to load): discardRoom still stops the audio session this attempt started.
      if (!room || get().currentRoom !== room) await discardRoom();

      if (stale()) return cancelled();

      return failed({ code: error instanceof VoiceTimeoutError ? 'timeout' : 'connect_failed', message: errorMessage(error), roomName: roomInfo.Name });
    }
  };

  const connect = async (roomInfo: VoiceChannel, token: string, rejoin: boolean): Promise<VoiceResult> => {
    const generation = ++connectGeneration;
    set(rejoin ? { isConnecting: true, selectedRoomId: roomInfo.Id } : { isConnecting: true, lastError: null, selectedRoomId: roomInfo.Id });
    const overall = createDeadline(CONNECT_OVERALL_TIMEOUT_MS, 'connectToRoom');

    if (rejoin) overall.start();

    try {
      return await Promise.race([runConnect(roomInfo, token, generation, rejoin, overall), overall.expired]);
    } catch (error) {
      // Overall timeout: invalidate the attempt so it discards its room whenever it resumes.
      logger.error({ message: 'Voice connect timed out', context: { roomName: roomInfo.Name, rejoin, error } });

      if (generation === connectGeneration) {
        connectGeneration++;
        set({ isConnecting: false });
      }

      const timeout: VoiceError = { code: 'timeout', roomName: roomInfo.Name };

      if (!rejoin) set({ lastError: timeout });

      return voiceFail(timeout);
    } finally {
      overall.stop();
    }
  };

  return {
    ...createInitialLiveKitState(),

    fetchVoiceSettings: async (options = {}) => {
      const ctx = getVoiceRuntime().getApiContext();

      if (!ctx) return voiceFail({ code: 'not_configured' });
      set({ isLoadingSettings: true });

      try {
        const response = await getDepartmentVoiceSettings(ctx, { forceRefresh: options.forceRefresh });
        const data = response?.Data;
        const enabled = Boolean(data?.VoiceEnabled);
        const rooms = enabled && Array.isArray(data?.Channels) ? [...data.Channels] : [];
        const selected = get().selectedRoomId;
        const selectedRoomId = rooms.some((room) => room.Id === selected) ? selected : ((rooms.find((room) => room.IsDefault) ?? rooms[0])?.Id ?? null);
        set({
          isVoiceEnabled: enabled,
          voipServerWebsocketSslAddress: data?.VoipServerWebsocketSslAddress ?? '',
          callerIdName: data?.CallerIdName ?? '',
          canConnectApiToken: data?.CanConnectApiToken ?? '',
          availableRooms: rooms,
          selectedRoomId,
          isLoadingSettings: false,
          settingsLoaded: true,
          settingsError: null,
        });

        return voiceOk;
      } catch (error) {
        logger.error({ message: 'Failed to fetch voice settings', context: { error } });
        const settingsError: VoiceError = { code: 'settings_failed', message: errorMessage(error) };
        set({ isLoadingSettings: false, settingsError });

        return voiceFail(settingsError);
      }
    },

    fetchCanConnectToVoice: async () => {
      const ctx = getVoiceRuntime().getApiContext();

      if (!ctx) return false;

      try {
        const response = await canConnectToVoiceSession(ctx, { token: get().canConnectApiToken });
        const canConnect = Boolean(response?.Data?.CanConnect);
        set({ canConnectToVoiceSession: canConnect });

        return canConnect;
      } catch (error) {
        logger.error({ message: 'Failed to check voice session capacity', context: { error } });
        set({ canConnectToVoiceSession: false });

        return false;
      }
    },

    selectRoom: (room) => set({ selectedRoomId: room?.Id ?? null }),
    setIsBottomSheetVisible: (isBottomSheetVisible) => set({ isBottomSheetVisible }),
    clearError: () => set({ lastError: null }),
    ensureMicrophonePermission: () => ensureMicrophonePermission(),

    connectToRoom: async (roomInfo, token) => {
      const state = get();

      if (!getVoiceCapabilities().ptt) return voiceFail({ code: 'voice_disabled', roomName: roomInfo.Name });

      if (state.isConnecting) return voiceFail({ code: 'busy', roomName: roomInfo.Name });

      if (state.isConnected && state.currentRoomInfo?.Id === roomInfo.Id) return voiceOk;

      // The member chose a channel themselves: a pending automatic rejoin gives way (its session is reused).
      clearRejoinTimer();
      rejoinAwaitingNetwork = false;
      rejoinAttempt = 0;

      if (!state.currentRoom) set({ isReconnecting: false });

      const result = await connect(roomInfo, token ?? roomInfo.Token, false);

      // The join failed with no channel left — it replaced a pending rejoin, or it left the previous channel before it
      // failed: nothing will rejoin, so the earlier channel's background session (CallKit call, foreground service,
      // headset monitoring, audio session) must not stay up with no channel behind it.
      if (!result.ok && result.error.code !== 'cancelled' && rejoinChannel !== null && !get().currentRoom) {
        endBackgroundSession();
        set(DISCONNECTED_STATE);
      }

      return result;
    },

    reconnect: async () => {
      const last = get().lastRoomInfo;

      if (!last) return voiceFail({ code: 'no_channel' });
      await get().fetchVoiceSettings({ forceRefresh: true });
      const fresh = get().availableRooms.find((room) => room.Id === last.Id) ?? last;

      return get().connectToRoom(fresh);
    },

    disconnectFromRoom: async () => {
      const generation = ++connectGeneration;
      // Waiting to rejoin a dropped channel: there is no room, but the background session is still up.
      const wasRejoining = rejoinChannel !== null;
      stopAutoRejoin();
      const { currentRoom } = get();

      if (!currentRoom && !wasRejoining) {
        if (get().isConnecting || get().isReconnecting) set({ isConnecting: false, isReconnecting: false });

        // Already leaving: done when that is.
        await teardown;

        return;
      }

      const running = tearDownChannel(currentRoom);
      teardown = running;

      try {
        await running;
      } finally {
        if (teardown === running) teardown = null;

        // A channel joined meanwhile owns the state now.
        if (generation === connectGeneration) set({ ...DISCONNECTED_STATE, isConnecting: false });
      }
    },

    setMicrophoneEnabled: async (enabled, source = 'ui') => {
      const room = get().currentRoom;

      if (!room) {
        logger.debug({ message: 'Microphone change ignored: no voice channel', context: { enabled, source } });

        return;
      }

      // Opening needs a live connection; closing never waits for one (a release while LiveKit reconnects still counts).
      if (enabled && room.state !== getLiveKitClient().ConnectionState.Connected) {
        logger.debug({ message: 'Microphone change ignored: room not connected', context: { enabled, state: room.state } });

        return;
      }

      if (microphoneChange?.room === room) {
        microphoneChange.wanted = enabled;
        microphoneChange.source = source;
        await microphoneChange.settled;

        return;
      }

      if (room.localParticipant.isMicrophoneEnabled === enabled) {
        if (get().isMicrophoneEnabled !== enabled) set({ isMicrophoneEnabled: enabled });

        return;
      }

      const change: MicrophoneChange = { room, wanted: enabled, source, settled: Promise.resolve(null) };
      microphoneChange = change;

      // The change is over in the same step that settles it: a press right after starts one of its own.
      change.settled = settleMicrophone(change).finally(() => {
        if (microphoneChange === change) microphoneChange = null;
      });
      const settled = await change.settled;

      // After the change has settled, so a release never waits for the talk chime.
      if (settled !== null) await quietly('Transmit sound', () => voiceSounds.play(settled ? 'startTransmitting' : 'stopTransmitting'));
    },

    toggleMicrophone: async (source = 'ui') => {
      const room = get().currentRoom;

      if (!room) return;
      await get().setMicrophoneEnabled(!isMicrophoneWanted(room), source);
    },

    startTransmitting: (source = 'ui') => get().setMicrophoneEnabled(true, source),
    stopTransmitting: (source = 'ui') => get().setMicrophoneEnabled(false, source),

    reset: async () => {
      await get().disconnectFromRoom();
      set(createInitialLiveKitState());
    },
  };
});

/** Test helper: forgets the automatic-rejoin and foreground-service bookkeeping between tests. Not for app code. */
export function resetLiveKitSessionForTests(): void {
  if (rejoinTimer) clearTimeout(rejoinTimer);
  rejoinTimer = null;
  rejoinChannel = null;
  rejoinAttempt = 0;
  rejoinAwaitingNetwork = false;
  unsubscribeNetwork?.();
  unsubscribeNetwork = null;
  foregroundServiceRunning = false;
  microphoneChange = null;
  teardown = null;
}

registerMicrophoneController({
  isActive: () => {
    const state = useLiveKitStore.getState();

    return state.isConnected && state.currentRoom !== null;
  },
  isConnecting: () => useLiveKitStore.getState().isConnecting,
  isMicrophoneEnabled: () => useLiveKitStore.getState().isMicrophoneEnabled,
  setMicrophoneEnabled: (enabled, source) => useLiveKitStore.getState().setMicrophoneEnabled(enabled, source),
  toggleMicrophone: (source) => useLiveKitStore.getState().toggleMicrophone(source),
});

// Re-route call audio when the Bluetooth device or the speaker selection changes mid-call (Responder).
useBluetoothAudioStore.subscribe((state, previous) => {
  if (state.selectedAudioDevices === previous.selectedAudioDevices && state.connectedDevice === previous.connectedDevice) return;

  if (useLiveKitStore.getState().isConnected) void applyAudioRouting(routeTarget());
});

/** The currently selected channel (falls back to the default / first channel). */
export const selectSelectedRoom = (state: Pick<LiveKitState, 'availableRooms' | 'selectedRoomId'>): VoiceChannel | null =>
  state.availableRooms.find((room) => room.Id === state.selectedRoomId) ?? state.availableRooms.find((room) => room.IsDefault) ?? state.availableRooms[0] ?? null;
