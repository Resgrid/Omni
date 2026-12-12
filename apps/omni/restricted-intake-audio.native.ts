import { playAudioClip } from '@resgrid/voice';
import { Directory, File, Paths } from 'expo-file-system';

let sequence = 0;

export async function playRestrictedAudio(data: ArrayBuffer, onFinished: () => void) {
  const folder = new Directory(Paths.cache, 'dispatch-evidence-playback');

  if (sequence === 0 && folder.exists) folder.delete();
  folder.create({ idempotent: true });
  const clip = new File(folder, 'source-' + ++sequence + '.wav');
  clip.create();

  const remove = () => {
    if (clip.exists) clip.delete();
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
