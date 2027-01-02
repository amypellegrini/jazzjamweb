// The Drills box of a lesson: pick a key, a tempo and a number of repeats, then play along with
// the rendered piano stem and drums backing while a cursor follows the score.
//
// The markup and its settings come from course data (src/_includes/block-chords/drills-box.njk).
// The audio comes from the render endpoint through render-api.mjs, or from the stand-in when the
// site is built without one. Playback is player.mjs: both stems on one clock, which this file
// reads every frame to place the cursor (timeline.mjs).

import { fetchRender, DrillRenderError } from "./render-api.mjs";
import { createPlayer } from "./player.mjs";
import { blockTiming, readScoreTiming } from "./block-timing.mjs";
import { COUNT_IN_STOPS, countInAt, positionAt, secondsAt, timesThrough } from "./timeline.mjs";
import { createStandinFetch, STANDIN_ENDPOINT } from "./standin.mjs";
import { createTracker } from "./tracking.mjs";
import { loadKeyboardChart } from "../keyboard-chart.mjs";
import { initFullScreen } from "./full-screen.mjs";
import { fitScore } from "./fit-score.mjs";
import { holdToRepeat } from "./hold.mjs";
import { createSeekBar } from "./seek-bar.mjs";
import { SESSIONS, keyStatuses, loadStanding, showKeyStatus } from "./key-status.mjs";

// A run that played the exercise through at least this many times asks the student how it went
// (#118). Repeats it jumped over are not among them (#220).
const ASSESS_AFTER = 4;

// The controls and the question about the run take each other's place at once, under a pointer or a
// finger that may be on its way down. For this long after, a press was aimed at what was there
// before: a double click on Stop, a tap on Piano as the run ends, Enter twice on an answer.
const SWAP_MS = 500;

// The error the box shows, named for the usage report: a fixed word, never the message itself.
const errorCode = (error) =>
  !(error instanceof DrillRenderError)
    ? "audio_failed" // the stems would not load or decode
    : error.status === 0
      ? "render_unreachable"
      : error.status >= 400
        ? "render_refused"
        : "render_unusable";

// The key a link asks this box for, ?key=<key>#<the box's id>, or null when it asks for none of
// its keys or for another drill (#117).
function linkedKey(box, config) {
  const key = new URLSearchParams(location.search).get("key");
  return location.hash === `#${box.id}` && config.keys.includes(key) ? key : null;
}

function initDrillsBox(box) {
  const config = JSON.parse(box.querySelector(".drills-config").textContent);
  const $ = (selector) => box.querySelector(selector);
  const $$ = (selector) => [...box.querySelectorAll(selector)];
  const el = {
    keys: $$(".drills-keys button"),
    chord: $(".drills-chord"),
    score: $(".drills-score img"),
    cursor: $(".drills-cursor"),
    keyboard: $(".keyboard"),
    controls: $(".drills-controls"),
    count: $(".drills-count-in-number"),
    countFill: $(".drills-count-in-fill"),
    countStops: COUNT_IN_STOPS.map((stop) => {
      const mark = document.createElement("span");
      mark.className = "drills-count-in-stop";
      mark.style.left = `${stop * 100}%`;
      return $(".drills-count-in").appendChild(mark);
    }),
    play: $(".drills-play"),
    steps: $$(".drills-step"),
    tempo: $(".drills-tempo-value"),
    repeats: $$(".drills-repeats button"),
    stems: $$(".drills-sound button"),
    progress: $(".drills-progress"),
    status: $(".drills-status-text"),
    transport: $(".drills-transport"),
    error: $(".drills-error"),
    assess: $(".drills-assess"),
    assessTempo: $(".drills-assess-tempo"),
  };

  // With no endpoint configured, the stand-in answers the same contract from inside the page.
  const source = config.endpoint
    ? { endpoint: config.endpoint, fetch: (...args) => fetch(...args) }
    : { endpoint: STANDIN_ENDPOINT, fetch: createStandinFetch() };
  // Usage events go to the same service (amypellegrini/jazzjamweb#153). With the stand-in there is
  // no service, and the tracker does nothing. It never throws, whatever happens to a report.
  // Nor does it for a demo.
  const tracker = createTracker({ endpoint: config.demo ? null : config.endpoint });

  const state = {
    mode: "idle", // idle | loading | playing | assess
    key: linkedKey(box, config) ?? config.home, // home is the key the exercise is written in
    tempo: config.tempo.start,
    repeats: config.repeats.start,
    muted: { piano: false, backing: false },
    statuses: {}, // key -> { status, tempo }, the latest self-assessment of each key
  };
  // Where the student has put the handle for the next run, 0 to 1. At the start, where it is unless
  // they move it, the run begins with its count-in; anywhere else, with the music there (#220).
  let chosen = 0;
  let reached = 0; // the last point of the render the playing run is known to have been at, in seconds
  let jumped = 0; // seconds of the render the playing run has jumped over, less any it went back
  let through = null; // counts the times the playing run has been through the exercise
  let assessing = null; // the run being asked about: { key, tempo, repeats }
  let swapped = -Infinity; // when the question last took the controls' place, or gave it back
  if (config.demo) {
    // A demo is always at the question, about the run its settings describe (drills-box.njk).
    state.mode = "assess";
    assessing = { key: state.key, tempo: state.tempo, repeats: state.repeats };
  }
  const answered = new Set(); // keys answered on this page, newer than anything stored
  let player = null;
  let render = null;
  let request = null;
  let positions = []; // where each block of the selected key sits on its score, once loaded
  let positionsKey = null; // the key those positions are for, or are being fetched for
  let positionsLoad = null; // the fetch in flight, if any
  let chart = []; // chart[i] = the keyboard chart's keys that block i plays, once loaded
  let chartKey = null; // the key that chart is for, or is being fetched for
  let chartLoad = null; // the fetch in flight, if any
  let scoreTiming = null; // when the selected key's blocks sound (readScoreTiming), once loaded
  let scoreTimingKey = null; // the key that timing is for, or is being fetched for
  let scoreTimingLoad = null; // the fetch in flight, if any
  let lit = []; // the keys lit on the chart
  let run = 0; // every Play and Stop starts a new run, so a slow load cannot start a stopped one
  let frame = 0;
  let perPass = 0; // blocks a pass in the playing render
  let warned = false; // whether this run has said its render and score do not match
  let shown = ""; // the repeat and block the page is showing
  let counted = ""; // the count-in stops and number the page is showing
  let waiting = 0; // the timer behind the "still preparing" message
  let waitStarted = 0; // when the visitor pressed Play, for how long they waited for the audio

  const scorePath = () => `${config.scores}${state.key}.musicxml`;
  const report = (type, props) => tracker.track(type, scorePath(), props);
  const setup = () => ({ key: state.key, tempo: state.tempo, repeats: state.repeats });
  const waited = () => Math.max(0, Math.round(performance.now() - waitStarted));
  // The player's clock is back at 0 once the stems have run out, which a held handle lets them do.
  const playedTo = () => (player?.playing() ? player.position() : reached);
  // The music ends before the stems do, so once they are out it has been played to its end.
  const musicAt = () => (player.playing() ? player.position() : Infinity);
  let reported = run; // the run whose end has been reported, so none is reported twice

  // Reports how the current run ended: played to the end, stopped early, or given up while its
  // audio was on its way. `finished` says the music reached its end, or an error ended the wait.
  const reportEnd = (finished) => {
    if (reported === run || state.mode === "idle" || state.mode === "assess") return;
    reported = run;
    if (state.mode === "playing")
      report(finished ? "drill_finished" : "drill_stopped", {
        ...setup(),
        ...(finished ? {} : { playedMs: Math.max(0, Math.round((playedTo() - jumped) * 1000)) }),
      });
    else if (!finished) report("wait_abandoned", { waitMs: waited() });
  };

  const chordOf = (key) => config.chord.replace("{key}", config.names[key]);

  // Fetches the key's positions unless they are loaded or on their way. Called on every Play, so
  // a fetch that failed is tried again; a run follows them from whenever they arrive.
  const loadPositions = (key) => {
    if (key === positionsKey && (positions.length || positionsLoad)) return;
    positionsKey = key;
    positions = [];
    const attempt = (positionsLoad = (async () => {
      try {
        const response = await fetch(`${config.scores}${key}.cursor.json`);
        if (!response.ok) throw new Error(`no positions (${response.status})`);
        const blocks = await response.json();
        if (attempt !== positionsLoad) return;
        positions = blocks;
        markHandle();
      } catch {
        // no positions yet: the drill plays without a cursor, and the next Play asks again
      } finally {
        if (attempt === positionsLoad) positionsLoad = null;
      }
    })());
  };

  // Puts the key's keyboard chart under the score in place of the last one: like the positions,
  // unless it is there or on its way, and tried again on the next Play if it failed.
  const loadChart = (key) => {
    if (key === chartKey && (chart.length || chartLoad)) return;
    chartKey = key;
    chart = [];
    const attempt = (chartLoad = (async () => {
      try {
        const { svg, keys } = await loadKeyboardChart(`${config.scores}${key}`);
        if (attempt !== chartLoad) return;
        el.keyboard.replaceChildren(svg);
        chart = keys;
        markHandle();
      } catch {
        if (attempt === chartLoad) el.keyboard.replaceChildren(); // never another key's chart
      } finally {
        if (attempt === chartLoad) chartLoad = null;
      }
    })());
  };

  // Fetches the key's published score for the time each block sounds at. Only once the handle has
  // been moved, as nothing else needs it; tried again like the positions.
  const loadScoreTiming = (key) => {
    if (key === scoreTimingKey && (scoreTiming || scoreTimingLoad)) return;
    scoreTimingKey = key;
    scoreTiming = null;
    const attempt = (scoreTimingLoad = (async () => {
      try {
        const response = await fetch(`${config.scores}${key}.musicxml`);
        if (!response.ok) throw new Error(`no score (${response.status})`);
        const xml = await response.text();
        if (attempt !== scoreTimingLoad) return;
        scoreTiming = readScoreTiming(xml);
        markHandle();
      } catch {
        // no chord to mark under the handle: the drill plays from there all the same
      } finally {
        if (attempt === scoreTimingLoad) scoreTimingLoad = null;
      }
    })());
  };

  // Lights the keys block `index` plays, and no others; none for -1.
  const light = (index) => {
    for (const key of lit) key.classList.remove("sounding");
    lit = chart[index] ?? [];
    for (const key of lit) key.classList.add("sounding");
  };

  // Puts the cursor on one of the score's positions, or away for none.
  const mark = (at) => {
    el.cursor.hidden = !at;
    if (!at) return;
    el.cursor.style.left = `${at.x}%`;
    // A score on several lines says which line each block is on.
    el.cursor.style.top = at.top == null ? "" : `${at.top}%`;
    el.cursor.style.bottom = at.bottom == null ? "" : `${100 - at.bottom}%`;
  };

  // The block Play would start on with the handle where it is, -1 for none: at either end of the bar
  // a run begins with its count-in.
  const blockUnderHandle = () => {
    const at = seekBar.at();
    if (!scoreTiming || at <= 0 || at >= 1) return -1;
    const timing = blockTiming(scoreTiming, state);
    return positionAt(timing, secondsAt(timing, at)).index;
  };

  // Marks the chord under the handle as a run marks the one that sounds, on the score and the
  // keyboard chart (#220). Only until something plays: a run marks its own. Called whenever the
  // handle, the key, the repeats or what has loaded changes.
  const markHandle = () => {
    if (state.mode === "playing") return;
    const index = state.mode === "assess" ? -1 : blockUnderHandle();
    // As in a run, each needs to be the same exercise as the score, block for block.
    const blocks = scoreTiming?.starts.length;
    mark(blocks === positions.length ? positions[index] : null);
    light(blocks === chart.length ? index : -1);
  };

  const showControls = () => {
    const locked = state.mode !== "idle";
    box.dataset.state = state.mode;
    for (const button of el.keys) {
      const key = button.dataset.key;
      button.setAttribute("aria-pressed", String(key === state.key));
      button.disabled = locked;
      showKeyStatus(button, chordOf(key), state.statuses[key]);
    }
    el.tempo.textContent = state.tempo;
    // A step stops at the end of the range, so both ends are reached exactly.
    for (const button of el.steps) {
      const end = Number(button.dataset.step) < 0 ? config.tempo.min : config.tempo.max;
      button.disabled = locked || state.tempo === end;
    }
    for (const button of el.repeats) {
      button.setAttribute("aria-pressed", String(Number(button.dataset.repeats) === state.repeats));
      button.disabled = locked;
    }
    // The sound toggles stay live while playing: that is how the student takes over the piano.
    for (const button of el.stems)
      button.setAttribute("aria-pressed", String(!state.muted[button.dataset.stem]));
    el.play.textContent = state.mode === "idle" || state.mode === "assess" ? "Play" : "Stop";
    // Until the student answers, the run is not over and nothing else starts: the question stands
    // where the controls were.
    const asking = state.mode === "assess";
    el.play.disabled = asking;
    el.controls.hidden = el.progress.hidden = asking;
    el.assess.hidden = !asking;
    // There before it is asked, too: in full screen the hidden question keeps its room (drills.css).
    el.assessTempo.textContent = (assessing ?? state).tempo;
  };

  // Brings a part of the box onto the screen, scrolling the page, or the box in full screen, no
  // further than that takes. One taller than the screen is shown from its top.
  const reveal = (part) => {
    const tall = part.getBoundingClientRect().height > window.innerHeight;
    part.scrollIntoView({ block: tall ? "start" : "nearest", behavior: "instant" });
  };

  const showKey = () => {
    const chord = chordOf(state.key);
    el.chord.textContent = chord;
    el.score.src = `${config.scores}${state.key}.svg`;
    el.score.alt = `Sheet music for the ${chord} drill`;
    loadPositions(state.key);
    loadChart(state.key);
    if (chosen) loadScoreTiming(state.key);
    markHandle();
  };

  // The count-in's bar, stops and number. With nothing to count, it is back at its start.
  const showCountIn = (count) => {
    const { passed, number, progress } = count ?? { passed: 0, number: null, progress: 0 };
    el.countFill.style.width = `${progress * 100}%`;
    if (`${passed}:${number}` === counted) return;
    counted = `${passed}:${number}`;
    el.count.textContent = number ?? "";
    el.countStops.forEach((stop, i) => stop.toggleAttribute("data-passed", i < passed));
  };

  // Called every frame; touches the page only when the drill has moved on to another block.
  const showPosition = (position) => {
    seekBar.show(position.progress);
    // The positions and the chart can arrive part-way through a run: a change to show, too.
    const block = `${position.repeat}:${position.index}:${positions.length}:${chart.length}`;
    if (block === shown) return;
    shown = block;
    // The cursor needs the score and the render to be the same exercise, block for block.
    const aligned = perPass === positions.length;
    if (!aligned && positions.length && !warned) {
      warned = true;
      console.warn(
        `Drills: the render has ${perPass} blocks a pass, the score ${positions.length}; playing without a cursor.`,
      );
    }
    mark(position.phase === "playing" && aligned ? positions[position.index] : null);
    light(position.phase === "playing" && perPass === chart.length ? position.index : -1);
    box.dataset.repeat = position.repeat;
    box.dataset.block = position.index;
    el.status.textContent =
      position.phase === "count-in"
        ? "Count-in"
        : `Repeat ${position.repeat + 1} of ${state.repeats}`;
  };

  // The end of a run. Stopped by hand, the sound stops with it; at the end of the music the
  // stems are left to ring out, as they were rendered. `elsewhere` says the student has started
  // something else on the page: a question then waits in the box, without calling them back to it.
  const stop = ({ ringOut = false, finished = ringOut, elsewhere = false } = {}) => {
    // Only a run that was playing has been through any of it.
    const completed = state.mode === "playing" ? through.upTo(finished ? Infinity : musicAt()) : 0;
    reportEnd(finished);
    run++;
    cancelAnimationFrame(frame);
    clearTimeout(waiting);
    if (!ringOut) player?.stop();
    assessing = completed >= ASSESS_AFTER ? { key: state.key, tempo: state.tempo, repeats: completed } : null;
    // A run that played has used the point it started from. One that never got to keeps it.
    if (state.mode === "playing") chosen = 0;
    state.mode = assessing ? "assess" : "idle";
    shown = "";
    box.removeAttribute("data-block");
    box.removeAttribute("data-repeat");
    el.status.textContent = "";
    seekBar.show(chosen);
    markHandle();
    showCountIn(null);
    showControls();
    if (assessing) swapped = performance.now();
    if (assessing && !elsewhere) {
      // The focus was on Stop, most likely, which is gone. On the question rather than on its first
      // answer, so that a second press of the key that stopped the run answers nothing.
      el.assess.focus({ preventScroll: true });
      reveal(el.assess);
    }
  };

  const follow = () => {
    const seconds = player.position();
    const position = positionAt(render, seconds);
    if (player.playing()) reached = seconds;
    // The run is over when the render says the music is, on the audio's own clock. Not while the
    // student holds the handle: they are about to say where it goes on, even once the stems are out.
    if (position.phase === "ended" || !player.playing()) {
      if (!seekBar.dragging()) return stop({ ringOut: true });
    } else {
      showPosition(position);
      // Nothing is counted until the stems sound: the first number comes with the first click.
      if (player.sounding() || position.phase === "playing") showCountIn(countInAt(render, seconds));
    }
    frame = requestAnimationFrame(follow);
  };

  // The student let go of the handle there, or moved it by the keyboard. A run that plays goes on
  // from that point; else the next one, or the one being prepared, starts there.
  const seekBar = createSeekBar(el.progress, {
    // Not a press meant for an answer that stood here before the swap, as for the buttons below.
    accepts: (event) => event.timeStamp - swapped >= SWAP_MS,
    // Asked for once on the way, so that a drag with no connection is no stream of requests.
    moved: () => {
      if (state.mode !== "playing" && scoreTimingKey !== state.key) loadScoreTiming(state.key);
      markHandle();
    },
    seek: (at) => {
      if (state.mode === "assess") return seekBar.show(chosen); // the run ended under the handle
      if (state.mode !== "playing") {
        chosen = at;
        loadPositions(state.key);
        loadScoreTiming(state.key);
        return markHandle();
      }
      const to = secondsAt(render, at);
      jumped += to - playedTo();
      through.jump(musicAt(), to);
      player.seek(to);
    },
  });

  const play = async () => {
    for (const hold of holds) hold.end(); // a tempo button still held: its change comes first
    const mine = ++run;
    waitStarted = performance.now();
    state.mode = "loading";
    el.error.hidden = true;
    // A render the endpoint has not made before takes it many seconds; a repeat is instant.
    // The box shows a spinner while it waits; these words are for screen readers only.
    el.status.textContent = "Preparing the audio…";
    waiting = setTimeout(() => {
      if (mine === run && state.mode === "loading")
        el.status.textContent =
          "Still preparing: a new key or tempo can take half a minute the first time.";
    }, 4000);
    player?.stop(); // a previous run may still be ringing out
    if (chosen === 1) chosen = 0; // nothing is left to play there: from the start again
    seekBar.show(chosen);
    showControls();
    loadPositions(state.key);
    loadChart(state.key);
    // One player at a time on the page: the lesson's examples and read-along narration stop
    // when a drill starts.
    for (const audio of document.querySelectorAll("audio")) audio.pause();
    try {
      // The context is created in this click, as browsers require before any sound.
      if (!player) {
        const context = new (window.AudioContext || window.webkitAudioContext)();
        player = createPlayer(context, {
          fetch: (...args) => fetch(...args),
          // Backstop: the stems ran out before the clock reached the end of the render.
          onEnded: () => state.mode === "playing" && !seekBar.dragging() && stop({ finished: true }),
        });
        for (const stem of ["piano", "backing"]) player.setMuted(stem, state.muted[stem]);
      }
      // Still in the click: the clock must start here, not after the awaits below, or iOS Safari
      // can leave it suspended and the drill silent.
      player.wake();
      // The endpoint renders the MusicXML the site publishes for the key, the file its sheet
      // music was engraved from, so the score path is the whole of what it needs to know.
      request = {
        score: `${config.scores}${state.key}.musicxml`,
        tempo: state.tempo,
        repeats: state.repeats,
      };
      const loaded = await fetchRender(source, request);
      if (mine !== run) return; // stopped while it rendered: no need for its stems
      const track = await player.load(loaded);
      if (mine !== run) return; // stopped while loading; the track is dropped, the player untouched
      clearTimeout(waiting);
      render = loaded;
      perPass = Math.max(...render.blocks.map((block) => block.index)) + 1;
      warned = false;
      // Both stems are fetched and decoded: only now does the clock start.
      jumped = chosen > 0 && chosen < 1 ? secondsAt(render, chosen) : 0;
      through = timesThrough(render, jumped);
      player.start(track, jumped);
      report("audio_ready", { waitMs: waited() });
      state.mode = "playing";
      report("drill_started", setup());
      showControls();
      follow();
    } catch (error) {
      if (mine !== run) return;
      console.error(error);
      stop({ finished: true }); // not given up: the error ended the wait
      report("error_shown", { code: errorCode(error) });
      el.error.textContent = "The drill's audio could not be loaded. Please try again.";
      el.error.hidden = false;
    }
  };

  // Stores an answer against the signed-in student's account. Signed out, it is not stored,
  // and the key keeps its colour only on this page. A failure changes nothing on the page.
  const store = async (run, assessment) => {
    if (!(await account)) return;
    try {
      await fetch(SESSIONS, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          exerciseId: config.exerciseId,
          key: run.key,
          tempoBpm: run.tempo,
          repeats: run.repeats,
          assessment,
        }),
      });
    } catch (error) {
      console.error(error);
    }
  };

  const answer = (assessment) => {
    const run = assessing;
    if (config.demo) {
      // Shown on the key and kept nowhere. The question stays, for the other answers to be tried.
      state.statuses[run.key] = { status: assessment, tempo: run.tempo };
      return showControls();
    }
    assessing = null;
    state.statuses[run.key] = { status: assessment, tempo: run.tempo };
    answered.add(run.key);
    state.mode = "idle";
    showControls();
    swapped = performance.now();
    el.play.focus({ preventScroll: true }); // the answer that had the focus is gone
    reveal(el.controls);
    store(run, assessment);
  };

  /** Moves the tempo one step, and says whether another step that way is left. */
  const stepTempo = (direction) => {
    if (state.mode !== "idle") return false;
    const { min, max, step } = config.tempo;
    state.tempo = Math.max(min, Math.min(max, state.tempo + direction * step));
    showControls();
    return state.tempo !== (direction < 0 ? min : max);
  };

  // Holding − or + keeps stepping (#149). A short press is an ordinary click, handled below. The
  // whole hold is one change of tempo in the usage report, not one for each step on the way.
  const holds = el.steps.map((button) => {
    let from;
    return holdToRepeat(button, {
      start: () => (from = state.tempo),
      step: () => stepTempo(Number(button.dataset.step)),
      end: () => {
        if (state.tempo !== from) report("setting_changed", { setting: "tempo", value: state.tempo });
      },
    });
  });

  box.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button || button.disabled) return;
    // Meant for what stood here before the swap. When it was made is what counts, not when a busy
    // page gets to it.
    if (event.timeStamp - swapped < SWAP_MS && el.transport.contains(button)) return;
    if (button.dataset.assessment) return state.mode === "assess" && answer(button.dataset.assessment);
    if (button === el.play) return state.mode === "idle" ? play() : stop();
    if (button.dataset.stem) {
      const stem = button.dataset.stem;
      state.muted[stem] = !state.muted[stem];
      player?.setMuted(stem, state.muted[stem]);
      report("mute_changed", { track: stem, muted: state.muted[stem] });
      return showControls();
    }
    if (state.mode !== "idle") return; // key, tempo and repeats are locked while playing
    const before = setup();
    if (button.dataset.key) {
      state.key = button.dataset.key;
      showKey();
    } else if (button.dataset.step) {
      stepTempo(Number(button.dataset.step));
    } else if (button.dataset.repeats) {
      state.repeats = Number(button.dataset.repeats);
      markHandle();
    }
    for (const setting of ["key", "tempo", "repeats"])
      if (state[setting] !== before[setting]) report("setting_changed", { setting, value: state[setting] });
    showControls();
  });

  // Enter held down on an answer goes on to press Play, which has the focus next: a key repeating
  // starts and stops nothing.
  el.play.addEventListener("keydown", (event) => event.repeat && event.key === "Enter" && event.preventDefault());

  // …and a drill stops when anything else on the page starts playing. Media events do not
  // bubble, so this listens on the way down.
  document.addEventListener(
    "play",
    (event) => {
      if (!(event.target instanceof HTMLMediaElement)) return;
      if (state.mode === "loading" || state.mode === "playing") stop({ elsewhere: true });
      else player?.stop(); // a finished run that is still ringing out
    },
    true,
  );

  // Leaving the page counts as stopping a drill that is playing or waiting, and sends what has not
  // been sent. A drill that plays is left alone. A wait is given up for good: leaving cancels the
  // render request on its way, and that failure is no error the visitor was shown. A page that
  // comes back (the back button) shows the box ready to play again. A hidden tab sends what has
  // not been sent too, as a page may never be shown again.
  window.addEventListener("pagehide", () => {
    if (state.mode === "loading") stop();
    else reportEnd(false);
    for (const hold of holds) hold.end();
    tracker.flush();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") tracker.flush();
  });

  // For tests and debugging: the clock and render behind what the box is showing.
  box.drills = {
    position: () => (player ? player.position() : 0),
    render: () => render,
    request: () => request,
  };

  // The statuses stored for this exercise, for a signed-in student; whether they are signed in.
  // A key answered on the page before they arrive keeps its newer answer.
  const account = config.demo ? null : (async () => {
    const { who, standing } = await loadStanding();
    if (who === "signed-in") {
      for (const [key, assessed] of Object.entries(keyStatuses(standing[config.exerciseId])))
        if (!answered.has(key)) state.statuses[key] = assessed;
      showControls();
    }
    // Only the Worker's signed_out answer has the alert before the box invite them to sign in
    // (#139). An outage or a failed request says nothing about who they are, so it stays hidden.
    if (who === "signed-out") for (const alert of document.querySelectorAll(".signin-alert")) alert.hidden = false;
    return who === "signed-in";
  })();

  const fullScreen = $(".drills-full-screen"); // a demo has none
  if (fullScreen) {
    initFullScreen(box, fullScreen);
    fitScore(box);
  }

  // An open question stays on the screen when the box or the page takes another width: full screen
  // opened or closed, the device turned. Both, as a tablet's lesson is one width whichever way up it
  // is. Another height alone is a phone's address bar coming and going under a student who scrolls,
  // and moves nothing. In the lesson, neither does a question they had scrolled away from; not so on
  // the way out of full screen, where they may have scrolled only to reach the button. The browser
  // reports sizes before what they brought into view, so `inView` is still how it was before.
  let inView = false;
  new IntersectionObserver((seen) => (inView = seen.at(-1).isIntersecting)).observe(el.assess);
  const page = document.documentElement;
  const widths = () => `${box.offsetWidth} in ${page.clientWidth}`;
  let shownAt = widths();
  let wasFull = false;
  const resized = new ResizeObserver(() => {
    if (widths() === shownAt) return;
    shownAt = widths();
    const full = box.hasAttribute("data-full-screen");
    if (assessing && !config.demo && (inView || full || wasFull)) reveal(el.assess);
    wasFull = full;
  });
  for (const sized of [box, page]) resized.observe(sized);

  if (state.key === config.home) {
    loadPositions(state.key);
    loadChart(state.key);
  } else showKey(); // the page is served showing the home key
  showControls();
}

for (const box of document.querySelectorAll("section.drills")) initDrillsBox(box);
