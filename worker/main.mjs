// What wrangler deploys: the Worker (index.mjs) with the whole of each lesson that needs a login
// built into it. `npm run build` writes those pages to _gated/, outside the published _site/
// (scripts/login-gate.mjs). They are imported here rather than in index.mjs because only wrangler
// can import an .html file; the tests hand index.mjs theirs. A lesson added here also needs its
// address in wrangler.jsonc's run_worker_first (unit/courses/login-gate.test.mjs checks both).
import sixthDiminishedScale from "../_gated/courses/block-chords/sixth-diminished-scale/index.html";
import { handleRequest } from "./index.mjs";

const gatedLessons = {
  "/courses/block-chords/sixth-diminished-scale/": { html: sixthDiminishedScale, access: "login" },
};

export default {
  fetch: (request, env) => handleRequest(request, env, { gatedLessons }),
};
