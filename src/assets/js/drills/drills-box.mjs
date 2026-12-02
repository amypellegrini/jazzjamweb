// The Drills box of a lesson: pick a key, a tempo and a number of repeats, then play along with
// the rendered piano stem and drums backing while a cursor follows the score.
//
// The markup and its settings come from course data (src/_includes/block-chords/drills-box.njk).
// The audio comes from the render endpoint through render-api.mjs, or from the stand-in when the
// site is built without one. Playback is player.mjs: both stems on one clock, which this file
// reads every frame to place the cursor (timeline.mjs).

import { fetchRender } from "./render-api.mjs";
import { createPlayer } from "./player.mjs";
import { positionAt } from "./timeline.mjs";
import { createStandinFetch, STANDIN_ENDPOINT } from "./standin.mjs";

const flat = (key) => key.replace("b", "♭");

function initDrillsBox(box) {
  const config = JSON.parse(box.querySelector(".drills-config").textContent);
  const $ = (selector) => box.querySelector(selector);
  const $$ = (selector) => [...box.querySelectorAll(selector)];
  const el = {
    keys: $$(".drills-keys button"),
    chord: $(".drills-chord"),
    note: $(".drills-note"),
    score: $(".drills-score img"),
    cursor: $(".drills-cursor"),
    play: $(".drills-play"),
    steps: $$(".drills-step"),
    tempo: $(".drills-tempo-value"),
    repeats: $$(".drills-repeats button"),
    stems: $$(".drills-sound button"),
    progress: $(".drills-progress"),
    fill: $(".drills-progress-fill"),
    status: $(".drills-status"),
    error: $(".drills-error"),
  };

  // With no endpoint configured, the stand-in answers the same contract from inside the page.
  const source = config.endpoint
    ? { endpoint: config.endpoint, fetch: (...args) => fetch(...args) }
    : { endpoint: STANDIN_ENDPOINT, fetch: createStandinFetch() };

  const state = {
    mode: "idle", // idle | loading | playing
    key: config.keys[0],
    tempo: config.tempo.start,
    repeats: config.repeats.start,
    muted: { piano: false, backing: false },
  };
  let player = null;
  let render = null;
  let request = null;
  let positions = []; // where each block of the selected key sits on its score
  let run = 0; // every Play and Stop starts a new run, so a slow load cannot start a stopped one
  let frame = 0;
  let shown = ""; // the repeat and block the page is showing

  const chordOf = (key) => config.chord.replace("{key}", flat(key));

  const loadPositions = async (key) => {
    positions = [];
    try {
      const blocks = await (await fetch(`${config.scores}${key}.cursor.json`)).json();
      if (key === state.key) positions = blocks;
    } catch {
      // no positions: the drill still plays, without a cursor
    }
  };

  const showControls = () => {
    const locked = state.mode !== "idle";
    box.dataset.state = state.mode;
    for (const button of el.keys) {
      button.setAttribute("aria-pressed", String(button.dataset.key === state.key));
      button.disabled = locked;
    }
    el.tempo.textContent = state.tempo;
    for (const button of el.steps) {
      const next = state.tempo + Number(button.dataset.step) * config.tempo.step;
      button.disabled = locked || next < config.tempo.min || next > config.tempo.max;
    }
    for (const button of el.repeats) {
      button.setAttribute("aria-pressed", String(Number(button.dataset.repeats) === state.repeats));
      button.disabled = locked;
    }
    // The sound toggles stay live while playing: that is how the student takes over the piano.
    for (const button of el.stems)
      button.setAttribute("aria-pressed", String(!state.muted[button.dataset.stem]));
    el.note.hidden = !state.muted.piano;
    el.play.textContent = locked ? "Stop" : "Play";
    el.progress.hidden = !locked;
  };

  const showKey = () => {
    const chord = chordOf(state.key);
    el.chord.textContent = chord;
    el.score.src = `${config.scores}${state.key}.svg`;
    el.score.alt = `Sheet music for the ${chord} drill`;
    loadPositions(state.key);
  };

  // Called every frame; touches the page only when the drill has moved on to another block.
  const showPosition = (position) => {
    el.fill.style.width = `${Math.round(position.progress * 1000) / 10}%`;
    const block = `${position.repeat}:${position.index}`;
    if (block === shown) return;
    shown = block;
    const at = position.phase === "playing" ? positions[position.index] : null;
    el.cursor.hidden = !at;
    if (at) {
      el.cursor.style.left = `${at.x}%`;
      // A score on several lines says which line each block is on.
      el.cursor.style.top = at.top == null ? "" : `${at.top}%`;
      el.cursor.style.bottom = at.bottom == null ? "" : `${100 - at.bottom}%`;
    }
    box.dataset.repeat = position.repeat;
    box.dataset.block = position.index;
    el.status.textContent =
      position.phase === "count-in"
        ? "Count-in"
        : `Repeat ${position.repeat + 1} of ${state.repeats}`;
  };

  const stop = () => {
    run++;
    cancelAnimationFrame(frame);
    player?.stop();
    state.mode = "idle";
    shown = "";
    el.cursor.hidden = true;
    box.removeAttribute("data-block");
    box.removeAttribute("data-repeat");
    el.status.textContent = "";
    el.fill.style.width = "0";
    showControls();
  };

  const follow = () => {
    const position = positionAt(render, player.position());
    if (position.phase === "ended") return stop();
    showPosition(position);
    frame = requestAnimationFrame(follow);
  };

  const play = async () => {
    const mine = ++run;
    state.mode = "loading";
    el.error.hidden = true;
    el.status.textContent = "Loading…";
    el.fill.style.width = "0";
    showControls();
    // One player at a time on the page: the lesson's own examples stop when a drill starts.
    for (const audio of document.querySelectorAll("audio")) audio.pause();
    try {
      // The context is created in this click, as browsers require before any sound.
      if (!player) {
        const context = new (window.AudioContext || window.webkitAudioContext)();
        player = createPlayer(context, {
          fetch: (...args) => fetch(...args),
          onEnded: () => state.mode === "playing" && stop(),
        });
        for (const stem of ["piano", "backing"]) player.setMuted(stem, state.muted[stem]);
      }
      request = {
        exercise: config.exercise,
        key: state.key,
        tempo: state.tempo,
        repeats: state.repeats,
      };
      const loaded = await fetchRender(source, request);
      await player.load(loaded);
      if (mine !== run) return; // stopped while loading
      render = loaded;
      player.start();
      state.mode = "playing";
      showControls();
      follow();
    } catch (error) {
      if (mine !== run) return;
      console.error(error);
      stop();
      el.error.textContent = "The drill's audio could not be loaded. Please try again.";
      el.error.hidden = false;
    }
  };

  box.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button || button.disabled) return;
    if (button === el.play) return state.mode === "idle" ? play() : stop();
    if (button.dataset.stem) {
      const stem = button.dataset.stem;
      state.muted[stem] = !state.muted[stem];
      player?.setMuted(stem, state.muted[stem]);
      return showControls();
    }
    if (state.mode !== "idle") return; // key, tempo and repeats are locked while playing
    if (button.dataset.key) {
      state.key = button.dataset.key;
      showKey();
    } else if (button.dataset.step) {
      const next = state.tempo + Number(button.dataset.step) * config.tempo.step;
      state.tempo = Math.max(config.tempo.min, Math.min(config.tempo.max, next));
    } else if (button.dataset.repeats) {
      state.repeats = Number(button.dataset.repeats);
    }
    showControls();
  });

  // …and a drill stops when anything else on the page starts playing. Media events do not
  // bubble, so this listens on the way down.
  document.addEventListener(
    "play",
    (event) => {
      if (event.target instanceof HTMLMediaElement && state.mode !== "idle") stop();
    },
    true,
  );

  // For tests and debugging: the clock and render behind what the box is showing.
  box.drills = {
    position: () => (player ? player.position() : 0),
    render: () => render,
    request: () => request,
  };

  loadPositions(state.key);
  showControls();
}

for (const box of document.querySelectorAll("section.drills")) initDrillsBox(box);
