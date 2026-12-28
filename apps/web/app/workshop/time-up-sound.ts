/** Two soft tones. Made here, so that no file has to be loaded when the time is up. */
const tones = [
  { frequency: 660, start: 0 },
  { frequency: 880, start: 0.22 },
] as const;
const toneSeconds = 0.5;
const volume = 0.18;

export interface TimeUpSound {
  /** Browsers stay silent until the person has clicked or typed once. */
  unlock: () => void;
  play: () => void;
  close: () => void;
}

export function createTimeUpSound(): TimeUpSound {
  let context: AudioContext | null = null;

  function wake(): AudioContext {
    context ??= new AudioContext();
    // Refused without a click before. The end of the time is also shown and announced.
    if (context.state === 'suspended') void context.resume().catch(() => undefined);
    return context;
  }

  return {
    unlock: () => {
      wake();
    },
    play: () => {
      const audio = wake();
      for (const { frequency, start } of tones) {
        const begin = audio.currentTime + start;
        const tone = new OscillatorNode(audio, { frequency });
        const gain = new GainNode(audio, { gain: 0 });
        gain.gain.setValueAtTime(0, begin);
        gain.gain.linearRampToValueAtTime(volume, begin + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, begin + toneSeconds);
        tone.connect(gain).connect(audio.destination);
        tone.start(begin);
        tone.stop(begin + toneSeconds);
      }
    },
    close: () => {
      void context?.close();
      context = null;
    },
  };
}
