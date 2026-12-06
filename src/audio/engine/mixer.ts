import { HALL, renderImpulse } from '../dsp/room.ts';

/**
 * The one place where everything that sounds comes together:
 *
 *   music ─┐
 *   sound ─┼─► sum ─► limiter ─► volume ─► loudspeakers
 *   room ──► convolution with the generated impulse response ─┘
 *
 * An instrument sends its dry sound to `music` (or `sound`) and a share of it to `room`, so all of them stand in
 * the same space. The limiter holds back what would clip on a small loudspeaker (decision 30).
 */
export interface Mixer {
  readonly context: BaseAudioContext;
  /** Dry input for music. */
  readonly music: AudioNode;
  /** Dry input for single sounds: work sounds, ambience. */
  readonly sound: AudioNode;
  /** Input of the shared room. */
  readonly room: AudioNode;
  readonly limiter: DynamicsCompressorNode;
  /** The last node before the loudspeakers, for a level meter. */
  readonly output: AudioNode;
  /** 0 to 1. */
  setVolume(volume: number): void;
  /** How much of the room is heard: 1 is as mixed, 0 is dry. */
  setRoom(level: number): void;
}

const ROOM_RETURN = 1;
/** Leaves the limiter little to do: it only catches the peaks of the fullest moments. */
const HEADROOM = 0.55;

/** Copies computed samples into a buffer of the context, one array per channel. */
export function toBuffer(context: BaseAudioContext, channels: readonly Float32Array[]): AudioBuffer {
  const first = channels[0];
  if (!first) throw new Error('no_channels');
  const buffer = context.createBuffer(channels.length, first.length, context.sampleRate);
  channels.forEach((samples, index) => buffer.getChannelData(index).set(samples));
  return buffer;
}

export function createMixer(context: BaseAudioContext, destination: AudioNode = context.destination): Mixer {
  const music = new GainNode(context, { gain: 1 });
  const sound = new GainNode(context, { gain: 1 });
  const room = new GainNode(context, { gain: 1 });
  const sum = new GainNode(context, { gain: HEADROOM });
  const impulse = renderImpulse({ ...HALL, sampleRate: context.sampleRate });
  const convolver = new ConvolverNode(context, { buffer: toBuffer(context, [impulse.left, impulse.right]), disableNormalization: true });
  const roomReturn = new GainNode(context, { gain: ROOM_RETURN });
  // Fast and steep: it leaves the music alone and only catches peaks.
  const limiter = new DynamicsCompressorNode(context, { threshold: -3, knee: 2, ratio: 20, attack: 0.003, release: 0.25 });
  const volume = new GainNode(context, { gain: 1 });

  music.connect(sum);
  sound.connect(sum);
  room.connect(convolver);
  convolver.connect(roomReturn);
  roomReturn.connect(sum);
  sum.connect(limiter);
  limiter.connect(volume);
  volume.connect(destination);

  return {
    context,
    music,
    sound,
    room,
    limiter,
    output: volume,
    setVolume(value) {
      volume.gain.setTargetAtTime(Math.min(1, Math.max(0, value)), context.currentTime, 0.03);
    },
    setRoom(level) {
      roomReturn.gain.setTargetAtTime(ROOM_RETURN * Math.max(0, level), context.currentTime, 0.03);
    },
  };
}
