// The Drills render endpoint, and the only module that knows its contract.
//
// The contract is v2 on amypellegrini/musicpracticepro#859 (02-12-2026):
//
//   GET <endpoint>/drills/render?score=<site path>&tempo=<40-240>&repeats=<1|4|8>
//   200 { score, tempo, repeats, countInBeats, durationSeconds,
//         stems: { piano: <url>, backing: <url> },
//         blocks: [{ repeat, index, startSeconds }, …] }
//   400 { error } a bad score path, tempo or repeats   404 the site has no such score
//   502 the site could not be reached                  422 the score cannot be rendered
//
// `score` is the path of a MusicXML this site publishes, one per key of a drill
// (/assets/courses/block-chords/drills/<score>/<key>.musicxml), beside the SVG engraved from it.
// The endpoint fetches that file from the site and renders both stems from it, so there is no
// exercise name or key in the request: the file is the exercise in its key. `blocks` holds one
// entry per note onset of the file, for every repeat, which is what the page's cursor has a
// position for.
//
// Both stems start at t=0, run the same length and include the count-in (the piano stem is silent
// through it). Everything else in the box works from what fetchRender returns, so a change to the
// contract is a change to this file.

const RENDER_PATH = "drills/render";

export class DrillRenderError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = "DrillRenderError";
    this.status = status;
  }
}

/** The request for one drill: a published score, at a tempo, a number of times through. */
export function renderUrl(endpoint, { score, tempo, repeats }) {
  const url = new URL(RENDER_PATH, endpoint.endsWith("/") ? endpoint : `${endpoint}/`);
  url.search = new URLSearchParams({ score, tempo, repeats }).toString();
  return url.href;
}

const isTime = (n) => typeof n === "number" && Number.isFinite(n) && n >= 0;

/**
 * Fetches the render of one drill and returns what the player needs:
 *   { countInBeats, durationSeconds, stems: { piano, backing }, blocks }
 * with the stem URLs absolute and the blocks in the order they sound. Rejects with a
 * DrillRenderError when the endpoint refuses, cannot be reached, or answers with a render the
 * player could not follow.
 */
export async function fetchRender({ endpoint, fetch }, request) {
  const url = renderUrl(endpoint, request);
  let response, body;
  try {
    response = await fetch(url, { headers: { Accept: "application/json" } });
    body = await response.json();
  } catch (cause) {
    if (response && !response.ok)
      throw new DrillRenderError(`The drill render failed (${response.status})`, response.status);
    throw new DrillRenderError(`The drill render could not be reached: ${cause.message}`);
  }
  if (!response.ok)
    throw new DrillRenderError(
      body?.error ? String(body.error) : `The drill render failed (${response.status})`,
      response.status,
    );

  const invalid = (what) => new DrillRenderError(`The drill render is unusable: ${what}`, response.status);
  for (const field of ["score", "tempo", "repeats"])
    if (String(body?.[field]) !== String(request[field]))
      throw invalid(`asked for ${field} ${request[field]}, got ${body?.[field]}`);
  if (!isTime(body.countInBeats)) throw invalid("no count-in length");
  for (const stem of ["piano", "backing"])
    if (typeof body.stems?.[stem] !== "string" || !body.stems[stem]) throw invalid(`no ${stem} stem`);
  if (!Array.isArray(body.blocks) || !body.blocks.length) throw invalid("no block timing");
  const blocks = body.blocks.map(({ repeat, index, startSeconds }) => {
    if (!Number.isInteger(repeat) || !Number.isInteger(index) || !isTime(startSeconds))
      throw invalid("a block without a repeat, index or start time");
    return { repeat, index, startSeconds };
  });
  blocks.sort((a, b) => a.startSeconds - b.startSeconds);
  if (!isTime(body.durationSeconds) || body.durationSeconds <= blocks.at(-1).startSeconds)
    throw invalid("it ends before its last block starts");

  return {
    countInBeats: body.countInBeats,
    durationSeconds: body.durationSeconds,
    stems: {
      piano: new URL(body.stems.piano, url).href,
      backing: new URL(body.stems.backing, url).href,
    },
    blocks,
  };
}
