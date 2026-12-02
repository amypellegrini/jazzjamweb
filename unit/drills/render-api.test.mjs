import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchRender, renderUrl, DrillRenderError } from "../../src/assets/js/drills/render-api.mjs";

const request = { exercise: "block-chords/c6-positions", key: "Bb", tempo: 120, repeats: 4 };
const body = () => ({
  exercise: "block-chords/c6-positions",
  key: "Bb",
  tempo: 120,
  repeats: 4,
  countInBeats: 8,
  durationSeconds: 28.5,
  stems: { piano: "/renders/abc/piano.mp3", backing: "https://cdn.example/abc/backing.mp3" },
  blocks: [
    { repeat: 0, index: 1, startSeconds: 4.5 },
    { repeat: 0, index: 0, startSeconds: 4 },
    { repeat: 1, index: 0, startSeconds: 10 },
  ],
});
const answering = (status, payload) => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(payload), { status });
  };
  return { fetch, calls };
};

test("asks the endpoint for one exercise, key, tempo and repeat count", async () => {
  const { fetch, calls } = answering(200, body());
  await fetchRender({ endpoint: "https://api.example/v1/", fetch }, request);
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    "https://api.example/v1/drills/render?exercise=block-chords%2Fc6-positions&key=Bb&tempo=120&repeats=4",
  );
  assert.equal(renderUrl("https://api.example", request), calls[0].url.replace("/v1", ""));
});

test("returns the stems as absolute URLs and the blocks in playing order", async () => {
  const { fetch } = answering(200, body());
  const render = await fetchRender({ endpoint: "https://api.example/v1", fetch }, request);
  assert.deepEqual(render, {
    countInBeats: 8,
    durationSeconds: 28.5,
    stems: {
      piano: "https://api.example/renders/abc/piano.mp3",
      backing: "https://cdn.example/abc/backing.mp3",
    },
    blocks: [
      { repeat: 0, index: 0, startSeconds: 4 },
      { repeat: 0, index: 1, startSeconds: 4.5 },
      { repeat: 1, index: 0, startSeconds: 10 },
    ],
  });
});

test("reports the endpoint's own message when it refuses the request", async () => {
  const { fetch } = answering(400, { error: "tempo must be between 40 and 240" });
  await assert.rejects(
    fetchRender({ endpoint: "https://api.example", fetch }, { ...request, tempo: 300 }),
    (error) =>
      error instanceof DrillRenderError &&
      error.status === 400 &&
      /tempo must be between 40 and 240/.test(error.message),
  );
});

test("refuses a render for something other than what was asked", async () => {
  for (const wrong of [{ key: "C" }, { tempo: 100 }, { repeats: 1 }, { exercise: "other" }]) {
    const { fetch } = answering(200, { ...body(), ...wrong });
    await assert.rejects(
      fetchRender({ endpoint: "https://api.example", fetch }, request),
      DrillRenderError,
      JSON.stringify(wrong),
    );
  }
});

test("refuses a render the player could not follow", async () => {
  const broken = [
    { stems: { piano: "/p.mp3" } },
    { stems: undefined },
    { blocks: [] },
    { blocks: [{ repeat: 0, index: 0 }] },
    { durationSeconds: 0 },
    { durationSeconds: 3 }, // shorter than its own last block
    { countInBeats: undefined },
  ];
  for (const part of broken) {
    const { fetch } = answering(200, { ...body(), ...part });
    await assert.rejects(
      fetchRender({ endpoint: "https://api.example", fetch }, request),
      DrillRenderError,
      JSON.stringify(part),
    );
  }
});

test("turns a network failure into the same error", async () => {
  const fetch = async () => {
    throw new TypeError("Failed to fetch");
  };
  await assert.rejects(fetchRender({ endpoint: "https://api.example", fetch }, request), DrillRenderError);
});
