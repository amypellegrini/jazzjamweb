// What every test's Chromium starts with (playwright.config.ts), for a spec that sets launch options
// of its own: those replace the config's, rather than add to them.
//
// Pages load the real Plausible script, and a stalled request to plausible.io holds up the page's
// load event until the test times out. Resolving the host to nothing fails it at once instead; tests
// that need Plausible stub it with page.route, which answers before any DNS lookup.
//
// Audio goes to Chromium's own null output instead of the machine's sound device: the Drills tests
// read an AudioContext's clock, which stalls when the device does not start (several browsers
// opening it at once), and a test run should be silent anyway.
export const BROWSER_ARGS = ["--host-resolver-rules=MAP plausible.io ~NOTFOUND", "--disable-audio-output"];
