import { playAudioClip } from '@resgrid/voice';

export async function playRestrictedAudio(data: ArrayBuffer, onFinished: () => void) {
  const url = URL.createObjectURL(new Blob([data], { type: 'audio/wav' }));

  try {
    const player = await playAudioClip(url, () => {
      URL.revokeObjectURL(url);
      onFinished();
    });

    return {
      stop: () => {
        player.stop();
        URL.revokeObjectURL(url);
      },
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}
