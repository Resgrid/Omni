// The stream store with the leaves Metro picks for web/Electron. The store's own tests run on the native leaves, so a
// function missing from a `.web.ts` twin only showed in production ("Teardown failed during wipe", TypeError on logout).
import type { ResetFunction } from '@resgrid/offline';

import { activateVariant } from '../../__tests__/helpers/variant';
import { registerVoiceResets } from '../../initialize';
import { configureVoice, resetVoiceRuntimeForTests } from '../../runtime';
import { useAudioStreamStore } from '../audio-stream-store';

jest.mock('@resgrid/api', () => ({ getDepartmentAudioStreams: jest.fn(), getDepartmentVoiceSettings: jest.fn(), canConnectToVoiceSession: jest.fn() }));

jest.mock('../../audio/audio-session', () => jest.requireActual('../../audio/audio-session.web'));

jest.mock('../stream-player', () => jest.requireActual('../stream-player.web'));

const mockPlay = jest.fn(async () => undefined);
const mockPause = jest.fn();

class FakeAudio {
  crossOrigin = '';
  paused = false;
  play = mockPlay;
  pause = mockPause;
  load = jest.fn();
  addEventListener = jest.fn();

  constructor(public src: string) {}
}

const stream = { Id: '1', Name: 'Scanner', Type: 'mp3', Url: 'https://audio.example.com/1.mp3' };

beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(globalThis, 'Audio', { value: FakeAudio, configurable: true, writable: true });
  resetVoiceRuntimeForTests();
  configureVoice({ getApiContext: () => null });
  activateVariant('dispatch');
});

it('plays and stops a stream on web', async () => {
  await expect(useAudioStreamStore.getState().playStream(stream)).resolves.toBe(true);
  expect(useAudioStreamStore.getState()).toMatchObject({ currentStream: { Id: '1' }, isPlaying: true, error: null });

  await useAudioStreamStore.getState().stopStream();
  expect(mockPause).toHaveBeenCalledTimes(1);
  expect(useAudioStreamStore.getState()).toMatchObject({ currentStream: null, isPlaying: false });
});

it('stops the stream and drops the department stream list in the logout teardown on web', async () => {
  const teardowns = new Map<string, ResetFunction>();
  registerVoiceResets({
    registerTeardown: (name, teardown) => {
      teardowns.set(name, teardown);

      return () => undefined;
    },
    registerStoreReset: () => () => undefined,
    registerPreservedKeys: () => undefined,
  });
  await useAudioStreamStore.getState().playStream(stream);
  useAudioStreamStore.setState({ availableStreams: [stream] });

  await teardowns.get('voice-audio-streams')?.('logout');

  expect(mockPause).toHaveBeenCalledTimes(1);
  expect(useAudioStreamStore.getState()).toMatchObject({ availableStreams: [], currentStream: null, isPlaying: false });
});
