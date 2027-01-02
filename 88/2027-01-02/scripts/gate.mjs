// QA only: the PR's own handleRequest, given one lesson that needs a purchase.
import full from "./full.html";
import l2 from "../pr/_gated/courses/block-chords/sixth-diminished-scale/index.html";
import { handleRequest } from "../pr/worker/index.mjs";
const gatedLessons = {
  "/courses/block-chords/sixth-diminished-scale/": l2,
  "/courses/block-chords/diminished-passing-tones/": { html: full, access: "purchase" },
};
const RC = "https://api.revenuecat.com";
const out = (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  return url.startsWith(RC) ? fetch("http://127.0.0.1:8094/__rc" + url.slice(RC.length), init) : fetch(input, init);
};
export default { fetch: (request, env) => handleRequest(request, env, { fetch: out, gatedLessons }) };
