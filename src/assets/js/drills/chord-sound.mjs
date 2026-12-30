// The sound of one chord of a drill, for stepping through them (amypellegrini/jazzjamweb#146). It
// is cut from the piano stem the render endpoint makes of the whole exercise, so a chord sounds as
// it does when the drill plays and there is no other source of sound to keep. One render, at one
// slow tempo and once through, holds every chord of a key; the endpoint keeps it, so only the first
// visitor ever to ask for it waits.

import { fetchRender } from "./render-api.mjs";
import { fetchStem } from "./player.mjs";

const LONGEST = 3; // seconds: a chord held for bars is not
const FADE = 0.02; // in and out of the cut, so it does not click

/**
 * @param context returns the page's AudioContext, made on the first call, which must be in a click
 * @param source  { endpoint, fetch }: where renders come from
 * @param fetch   how to fetch a stem
 * @param tempo   the tempo the chords are rendered at: the slower, the longer each one sounds
 */
export function createChordSound({ context, source, fetch, tempo }) {
  let loaded = null; // the latest score asked for: { score, audio: promise of { buffer, render }, abort }
  let latest = 0; // every play() and stop() is newer than what is on its way
  let sounding = null;

  const load = (score) => {
    if (loaded?.score === score) return loaded.audio;
    loaded?.abort.abort(); // another key now: nobody is waiting for the last one's audio
    const abort = new AbortController();
    const signal = abort.signal;
    const mine = { score, abort };
    mine.audio = (async () => {
      const cancellable = { endpoint: source.endpoint, fetch: (url, init) => source.fetch(url, { ...init, signal }) };
      const render = await fetchRender(cancellable, { score, tempo, repeats: 1 });
      const buffer = await fetchStem(context(), (url) => fetch(url, { signal }), render.stems.piano);
      return { buffer, render };
    })();
    // Whoever plays it hears of a failure; the next chord asks again.
    mine.audio.catch(() => loaded === mine && (loaded = null));
    loaded = mine;
    return mine.audio;
  };

  const silence = () => {
    if (!sounding) return;
    const { node, gain } = sounding;
    sounding = null;
    const now = context().currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(1, now);
    gain.gain.linearRampToValueAtTime(0, now + FADE);
    node.stop(now + FADE);
  };

  return {
    /**
     * Plays chord `index` of a score of `count` chords, once, as soon as its audio is there. Call it
     * synchronously in the click: iOS Safari starts no audio outside one. Resolves to whether it
     * sounded: not when another chord, or stop(), came first. Rejects when its audio cannot be had.
     */
    async play(score, index, count) {
      const mine = ++latest;
      silence();
      const clock = context();
      if (clock.state !== "running") clock.resume().catch(() => {});
      let audio;
      try {
        audio = await load(score);
      } catch (error) {
        if (mine !== latest) return false;
        throw error;
      }
      if (mine !== latest) return false;
      const { buffer, render } = audio;
      const { blocks, durationSeconds } = render;
      if (blocks.length !== count) throw new Error(`The render has ${blocks.length} blocks, the score ${count}`);
      const start = blocks[index].startSeconds;
      const seconds = Math.min(LONGEST, (blocks[index + 1]?.startSeconds ?? durationSeconds) - start);

      const node = clock.createBufferSource();
      const gain = clock.createGain();
      node.buffer = buffer;
      node.connect(gain);
      gain.connect(clock.destination);
      const now = clock.currentTime;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(1, now + FADE / 4);
      gain.gain.setValueAtTime(1, now + seconds - FADE);
      gain.gain.linearRampToValueAtTime(0, now + seconds);
      node.onended = () => {
        node.disconnect();
        gain.disconnect();
        if (sounding?.node === node) sounding = null;
      };
      node.start(now, start, seconds);
      sounding = { node, gain };
      return true;
    },

    /** Silences the chord that is sounding, or keeps one still on its way from sounding. */
    stop() {
      latest++;
      silence();
    },
  };
}
