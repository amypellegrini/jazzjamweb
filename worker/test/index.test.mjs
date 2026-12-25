import { test } from "node:test";
import assert from "node:assert/strict";
import { handleRequest } from "../index.mjs";

function assetsStub() {
  const requests = [];
  return {
    requests,
    fetch: async (request) => {
      requests.push(request);
      return new Response("static page", { status: 200 });
    },
  };
}

test("serves every non-auth request from the static assets", async () => {
  const ASSETS = assetsStub();
  const response = await handleRequest(new Request("https://jazzjam.app/courses/block-chords/"), { ASSETS });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "static page");
  assert.equal(ASSETS.requests.length, 1);
  assert.equal(new URL(ASSETS.requests[0].url).pathname, "/courses/block-chords/");
});

for (const path of ["/articles/block-chords/", "/articles/block-chords"]) {
  test(`redirects the retired block chords article ${path} to the course`, async () => {
    const ASSETS = assetsStub();
    const response = await handleRequest(new Request(`https://jazzjam.app${path}?ref=yt`), { ASSETS });
    assert.equal(response.status, 301);
    assert.equal(response.headers.get("Location"), "/courses/block-chords/?ref=yt");
    assert.equal(ASSETS.requests.length, 0);
  });
}
