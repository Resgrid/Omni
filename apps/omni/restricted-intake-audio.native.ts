import { playAudioClip } from '@resgrid/voice';
import { Directory, File, Paths } from 'expo-file-system';

let sequence = 0;

export async function playRestrictedAudio(data: ArrayBuffer, onFinished: () => void) {
  const folder = new Directory(Paths.cache, 'dispatch-evidence-playback');

  // The first playback of a run sweeps clips an earlier run left behind (best effort: a locked file is swept next run).
  if (sequence === 0 && folder.exists) {
    try {
      folder.delete();
    } catch {
      // Left for the next run's sweep.
    }
  }

  folder.create({ idempotent: true });
  const clip = new File(folder, 'source-' + ++sequence + '.wav');
  clip.create();

  // Best effort: a failed delete (a file still locked right after the player stops) must not stop playback cleanup or hide its error.
  const remove = () => {
    try {
      if (clip.exists) clip.delete();
    } catch {
      // Swept by the next run's first playback.
    }
  };

  try {
    clip.write(new Uint8Array(data));

    const player = await playAudioClip(clip.uri, () => {
      remove();
      onFinished();
    });

    return {
      stop: () => {
        player.stop();
        remove();
      },
    };
  } catch (error) {
    remove();
    throw error;
  }
}
