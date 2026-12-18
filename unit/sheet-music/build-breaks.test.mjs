import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";

// build()'s `breaks` names the measures that start a new line of the score. Without it an
// exercise (`lines`) breaks before measure 2 only, and anything else never breaks. Importing the
// module renders nothing (see import.test.mjs), so build() is called directly on a four-measure
// score and the measures carrying <print new-system="yes"/> are read back.
const script = path.join(import.meta.dirname, "../../scripts/sheet-music/block-chords.py");
const probe = `
import importlib.util, json, os, re, sys
sys.argv = ["importer"]
spec = importlib.util.spec_from_file_location("block_chords", os.environ["PROBE_MODULE"])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
bar = [(8, "C6", ["C5"], ["C4"])]
def starts(**kw):
    xml = m.build("t", [bar] * 4, **kw)
    return [int(n) for n, body in re.findall(r'<measure number="(\\d+)">(.*?)</measure>', xml, re.S)
            if body.startswith('<print new-system="yes"/>')]
print(json.dumps({
    "plain": starts(),
    "lines": starts(lines=True),
    "breaks": starts(breaks={2, 4}),
    "breaksOverLines": starts(lines=True, breaks={3}),
    "noBreaks": starts(lines=True, breaks=set()),
}))
`;

const version = spawnSync("python3", ["-c", "import sys; print(*sys.version_info[:2])"], { encoding: "utf8" });
const [major, minor] = (version.stdout ?? "").trim().split(" ").map(Number);
const skip = version.status !== 0 || major < 3 || (major === 3 && minor < 12) ? "needs python3 >= 3.12" : false;

test("build() starts a new line at each measure `breaks` names, instead of the exercise default", { skip }, () => {
  const run = spawnSync("python3", ["-B", "-c", probe], {
    encoding: "utf8",
    env: { ...process.env, MSCORE: "/usr/bin/false", PROBE_MODULE: script },
  });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), {
    plain: [],
    lines: [2],
    breaks: [2, 4],
    breaksOverLines: [3],
    noBreaks: [],
  });
});
