// What wrangler deploys: the Worker (index.mjs) with the whole of each lesson that is not open to
// everyone built into it. `npm run build` writes those pages, and the module that lists them, to
// _gated/, outside the published _site/ (scripts/login-gate.mjs). They are imported here rather
// than in index.mjs because only wrangler can import an .html file; the tests hand index.mjs
// theirs. Each lesson's address also has to be in wrangler.jsonc's run_worker_first
// (unit/courses/login-gate.test.mjs checks that).
import gatedLessons from "../_gated/lessons.mjs";
import { handleRequest } from "./index.mjs";

export default {
  fetch: (request, env) => handleRequest(request, env, { gatedLessons }),
};
