// Drill usage events (amypellegrini/jazzjamweb#153): what the Drills box tells the render service
// about how a drill was used, so the owner can see it there (amypellegrini/musicpracticepro#867).
// The only module that knows that contract:
//
//   POST <endpoint>/drills/events   {"events":[ <event>, … ]}  1–50 events, sent as text/plain
//   (so the browser needs no preflight); the response is ignored, whatever it is.
//
//   <event> = { type, at: <the browser's ISO-8601 UTC time>, score: <the render's score path>, …props }
//
// Nothing that identifies a visitor is sent: no cookie (credentials are omitted), no stored id,
// no account. Only the props named in EVENTS below leave the page.
//
// Tracking never breaks a drill. track() and flush() never throw, and every failure on the way
// out (a blocked request, no network, no fetch, no sendBeacon) is dropped where it happens. With
// no endpoint, as in a build that plays the stand-in, the tracker does nothing at all.

const EVENTS_PATH = "drills/events";
const MAX_BATCH = 50;
const RUN = ["key", "tempo", "repeats"];

/** Each event type, and the props it carries after type, at and score. */
const EVENTS = {
  drill_started: RUN,
  drill_finished: RUN,
  drill_stopped: [...RUN, "playedMs"],
  setting_changed: ["setting", "value"],
  mute_changed: ["track", "muted"],
  audio_ready: ["waitMs"],
  wait_abandoned: ["waitMs"],
  error_shown: ["code"],
};

/** Where the events go: beside drills/render, on the same endpoint. */
export function eventsUrl(endpoint) {
  return new URL(EVENTS_PATH, endpoint.endsWith("/") ? endpoint : `${endpoint}/`).href;
}

/**
 * Sends one batch, fire and forget: a keepalive fetch, so it survives the page being left, or
 * sendBeacon where fetch cannot. Never throws, never rejects.
 */
export function post(url, body, { fetch = globalThis.fetch, navigator = globalThis.navigator } = {}) {
  try {
    if (typeof fetch === "function") {
      fetch(url, {
        method: "POST",
        body,
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        keepalive: true,
        mode: "no-cors",
        credentials: "omit",
      }).catch(() => {});
      return;
    }
  } catch {
    // fetch refused it outright (an old browser without keepalive): try the beacon instead
  }
  try {
    navigator?.sendBeacon?.(url, body);
  } catch {
    // nowhere left to send it: the event is lost, the drill is not
  }
}

/**
 * A tracker for one Drills box. Events are gathered for `delayMs` and sent together; flush()
 * sends whatever is waiting at once (the page is being left).
 */
export function createTracker({
  endpoint,
  send = post,
  now = () => new Date(),
  delayMs = 1000,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
} = {}) {
  let url = null;
  try {
    if (typeof endpoint === "string" && endpoint.trim()) url = eventsUrl(endpoint.trim());
  } catch {
    url = null; // an endpoint that is no URL has nowhere to send to
  }
  let queue = [];
  let timer = null;

  const flush = () => {
    try {
      if (timer !== null) clearTimer(timer);
    } catch {
      // the timer is gone either way
    }
    timer = null;
    const events = queue;
    queue = [];
    for (let i = 0; i < events.length; i += MAX_BATCH) {
      try {
        send(url, JSON.stringify({ events: events.slice(i, i + MAX_BATCH) }));
      } catch {
        // dropped: tracking never breaks a drill
      }
    }
  };

  const track = (type, score, props = {}) => {
    if (!url || !EVENTS[type]) return;
    try {
      const event = { type, at: now().toISOString(), score };
      for (const name of EVENTS[type]) if (props[name] !== undefined) event[name] = props[name];
      queue.push(event);
      if (queue.length >= MAX_BATCH) return flush();
      if (timer === null) timer = setTimer(flush, delayMs);
    } catch {
      // dropped: tracking never breaks a drill
    }
  };

  return { track, flush };
}
