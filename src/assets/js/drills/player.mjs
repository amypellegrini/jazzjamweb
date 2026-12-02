// Plays a drill's two stems against one clock, the way the JazzJam app does: the piano stem and
// the backing stem are whole pre-rendered tracks (count-in and repeats included), started at the
// same instant of the AudioContext's clock. That clock is the central timer: position() is read
// from it, so whatever follows the audio (the cursor, the repeat counter, the end of the run)
// follows the very clock the audio is scheduled on. Muting a stem turns its gain down; nothing
// stops or restarts, so the other stem and the clock carry on untouched.
//
// The stems run longer than the music (the last notes ring out), so when a run is over is the
// render's durationSeconds on this clock, for the owner to decide. onEnded is only the backstop.

const STEMS = ["piano", "backing"];
const LEAD_SECONDS = 0.1; // time to schedule both stems before either sounds

/**
 * @param context an AudioContext (created in the click that starts playback)
 * @param fetch   how to fetch a stem
 * @param onEnded called when the stems run out on their own (not on stop())
 */
export function createPlayer(context, { fetch, onEnded = () => {} }) {
  const muted = { piano: false, backing: false };
  let buffers = null;
  let nodes = null; // { piano: { source, gain }, backing: { source, gain } } while playing
  let startedAt = null;

  const fetchStem = async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`A drill stem failed to load (${response.status})`);
    return context.decodeAudioData(await response.arrayBuffer());
  };

  return {
    /** Fetches and decodes both stems of a render. */
    async load(render) {
      const [piano, backing] = await Promise.all(STEMS.map((stem) => fetchStem(render.stems[stem])));
      buffers = { piano, backing };
    },

    /** Starts both stems together, a moment from now. */
    start() {
      this.stop();
      if (context.state === "suspended") context.resume();
      const run = {};
      for (const stem of STEMS) {
        const source = context.createBufferSource();
        const gain = context.createGain();
        source.buffer = buffers[stem];
        gain.gain.value = muted[stem] ? 0 : 1;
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
        run[stem].source.start(when);
      }
      nodes = run;
      startedAt = when;
    },

    /** Seconds since the stems started: the drill's clock. 0 until they sound, and when stopped. */
    position() {
      return startedAt === null ? 0 : Math.max(0, context.currentTime - startedAt);
    },

    playing() {
      return nodes !== null;
    },

    /** Silences or restores one stem ("piano" or "backing"), now and for the next start. */
    setMuted(stem, on) {
      muted[stem] = on;
      if (nodes) nodes[stem].gain.gain.value = on ? 0 : 1;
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
