// Plays a drill's two stems against one clock, the way the JazzJam app does: the piano stem and
// the backing stem are whole pre-rendered tracks (count-in and repeats included), started at the
// same instant of the AudioContext's clock. That clock is the central timer: position() is read
// from it, so whatever follows the audio (the cursor, the repeat counter, the end of the run)
// follows the very clock the audio is scheduled on. Muting a stem turns its gain down; nothing
// stops or restarts, so the other stem and the clock carry on untouched.
//
// A run can start part-way into the stems, and jump to another point of them: both are started
// again from that point, at one instant, and the clock is set to match. The clock is always the
// time into the stems, wherever the run began.
//
// The count-in is on the backing stem, and it is always heard: with Backing off, the backing
// sounds until the first block starts and goes silent at that instant, scheduled on the audio
// clock so no drum bleeds past the count-in and no count beat is cut short.
//
// The stems run longer than the music (the last notes ring out), so when a run is over is the
// render's durationSeconds on this clock, for the owner to decide. onEnded is only the backstop.
//
// load() changes nothing in the player: it hands back a track (both stems and the count-in), and
// only start(track) makes it the one that plays. A load that lands after a newer one has started,
// a run the student stopped while it prepared, cannot touch the run that is playing.

const STEMS = ["piano", "backing"];
const LEAD_SECONDS = 0.1; // time to schedule both stems before either sounds

/**
 * @param context an AudioContext (created in the click that starts playback)
 * @param fetch   how to fetch a stem
 * @param onEnded called when the stems run out on their own (not on stop())
 */
export function createPlayer(context, { fetch, onEnded = () => {} }) {
  const muted = { piano: false, backing: false };
  let nodes = null; // { piano: { source, gain }, backing: { source, gain } } while playing
  let startedAt = null;
  let from = 0; // how far into the stems they were started
  let countIn = 0; // seconds from the start of the stems to the first block
  let current = null; // the track that plays, or played last

  // Sets a playing stem's gain for its mute state, from now on. The backing stays up until the
  // count-in is over, then follows Backing. Started past the count-in, it follows it at once.
  const apply = (stem) => {
    const { gain } = nodes[stem].gain;
    const firstBlock = startedAt + countIn;
    const holding = stem === "backing" && muted.backing && from < countIn && context.currentTime < firstBlock;
    gain.cancelScheduledValues(0);
    gain.value = muted[stem] && !holding ? 0 : 1;
    if (holding) gain.setValueAtTime(0, firstBlock);
  };

  const fetchStem = async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`A drill stem failed to load (${response.status})`);
    return context.decodeAudioData(await response.arrayBuffer());
  };

  // A clock that is not running is resumed; iOS Safari honours that only inside a user gesture.
  const wake = () => {
    if (context.state !== "running") context.resume().catch(() => {});
  };

  return {
    /**
     * Starts the clock if it is suspended. Call it synchronously in the click that starts a drill,
     * before anything is awaited: iOS Safari will not start audio from outside the gesture.
     */
    wake,

    /** Fetches and decodes both stems of a render, and returns them as a track for start(). */
    async load(render) {
      const [piano, backing] = await Promise.all(STEMS.map((stem) => fetchStem(render.stems[stem])));
      return { buffers: { piano, backing }, countIn: render.blocks?.[0]?.startSeconds ?? 0 };
    },

    /** Starts both stems of a loaded track together, a moment from now, `at` seconds into them. */
    start(track, at = 0) {
      this.stop();
      current = track;
      const { buffers } = track;
      countIn = track.countIn;
      from = at;
      wake(); // a backstop: the owner has already woken the clock in the click
      const run = {};
      for (const stem of STEMS) {
        const source = context.createBufferSource();
        const gain = context.createGain();
        source.buffer = buffers[stem];
        source.connect(gain);
        gain.connect(context.destination);
        run[stem] = { source, gain };
      }
      const when = context.currentTime + LEAD_SECONDS;
      let over = false;
      for (const stem of STEMS) {
        run[stem].source.onended = () => {
          if (over || nodes !== run) return; // stopped by hand, or already reported
          over = true;
          nodes = null;
          startedAt = null;
          onEnded();
        };
        run[stem].source.start(when, at);
      }
      nodes = run;
      startedAt = when - at; // when the start of the stems would have sounded
      for (const stem of STEMS) apply(stem);
    },

    /** Jumps to another point of the track, `at` seconds into its stems, and plays on from there. */
    seek(at) {
      if (current) this.start(current, at);
    },

    /**
     * Seconds into the stems: the drill's clock. Where they were started until they sound, and 0
     * when stopped.
     */
    position() {
      return startedAt === null ? 0 : Math.max(from, context.currentTime - startedAt);
    },

    playing() {
      return nodes !== null;
    },

    /** Whether the stems have reached the instant they were scheduled for: false in the lead-in. */
    sounding() {
      return startedAt !== null && context.currentTime >= startedAt + from;
    },

    /**
     * Silences or restores one stem ("piano" or "backing"), now and for the next start. The
     * backing's count-in sounds either way: muted during it, the backing goes silent when it ends.
     */
    setMuted(stem, on) {
      muted[stem] = on;
      if (nodes) apply(stem);
    },

    stop() {
      if (!nodes) return;
      const run = nodes;
      nodes = null;
      startedAt = null;
      for (const stem of STEMS) {
        try {
          run[stem].source.stop();
        } catch {
          // already ended
        }
        run[stem].source.disconnect();
        run[stem].gain.disconnect();
      }
    },
  };
}
