import { HALL, renderImpulse } from '../dsp/room.ts';
import { VOLUME_TIME_CONSTANT } from './volume.ts';

/**
 * The one place where everything that sounds comes together:
 *
 *   music ───────────────────────────────────────┐
 *   musicRoom ─► the room of the music ──────────┴─► the music's bus ─┐
 *   sound ───────────────────────────────────────┐                    ├─► limiter ─► volume ─► loudspeakers
 *   room ─► convolution with the generated room ─┴─► the sounds' bus ─┘
 *
 * An instrument sends its dry sound to `music` and a share of it to `musicRoom`; a single sound, which is
 * anything that is no music, goes to `sound` and `room`. Today both stand in the same space: the music's room
 * is the one room. The two buses are apart so that what is done to the music as a whole (a larger hall, a
 * compressor over the orchestra) is not done to the single sounds, which nobody has listened to that way. Each
 * bus takes the headroom off before anything else, so such an effect sees the level it would see on the sum.
 * The limiter holds back what would clip on a small loudspeaker (decision 30).
 */
export interface Mixer {
  readonly context: BaseAudioContext;
  /** Dry input for music. */
  readonly music: AudioNode;
  /** Input of the room the music stands in. */
  readonly musicRoom: AudioNode;
  /** Dry input for single sounds: whatever is no music. */
  readonly sound: AudioNode;
  /** Input of the room the single sounds stand in. */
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
  // One room for both today. A room of its own for the music would be a second convolution, returned to the
  // music's bus.
  const musicRoom = room;
  const musicBus = new GainNode(context, { gain: HEADROOM });
  const soundBus = new GainNode(context, { gain: HEADROOM });
  const impulse = renderImpulse({ ...HALL, sampleRate: context.sampleRate });
  const convolver = new ConvolverNode(context, { buffer: toBuffer(context, [impulse.left, impulse.right]), disableNormalization: true });
  const roomReturn = new GainNode(context, { gain: ROOM_RETURN });
  // Fast and steep: it leaves the music alone and only catches peaks.
  const limiter = new DynamicsCompressorNode(context, { threshold: -3, knee: 2, ratio: 20, attack: 0.003, release: 0.25 });
  const volume = new GainNode(context, { gain: 1 });

  music.connect(musicBus);
  sound.connect(soundBus);
  room.connect(convolver);
  convolver.connect(roomReturn);
  // While the music shares the room, the room's return goes with the sounds: the sum is the same either way.
  roomReturn.connect(soundBus);
  // Anything that is done to the music as a whole belongs between its bus and the limiter.
  musicBus.connect(limiter);
  soundBus.connect(limiter);
  limiter.connect(volume);
  volume.connect(destination);

  return {
    context,
    music,
    musicRoom,
    sound,
    room,
    limiter,
    output: volume,
    setVolume(value) {
      volume.gain.setTargetAtTime(Math.min(1, Math.max(0, value)), context.currentTime, VOLUME_TIME_CONSTANT);
    },
    setRoom(level) {
      roomReturn.gain.setTargetAtTime(ROOM_RETURN * Math.max(0, level), context.currentTime, 0.03);
    },
  };
}
