import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";

// The course's examples are written in even eighths and played with swing (amypellegrini/jazzjamweb#177):
// the offbeat eighth sounds two thirds of the way into its beat, in the audio MuseScore renders and
// in the cursor timings written beside it. A score named in STRAIGHT is played as written. The
// module is imported without rendering (see import.test.mjs) and MuseScore is replaced by a
// recorder, so these tests read what it would be asked to play.
const root = path.join(import.meta.dirname, "../..");
const probe = `
import contextlib, importlib.util, io, json, os, re, shutil, sys, tempfile
sys.argv = ["importer"]
spec = importlib.util.spec_from_file_location("block_chords", os.environ["PROBE_MODULE"])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
ASSETS, K = m.OUT, "exercise-m7-diatonic"  # two bars of six eighths and a quarter
def render(straight):
    calls = []
    def musescore(cmd, **kwargs):
        out = cmd[cmd.index("-o") + 1]
        style = open(cmd[cmd.index("-S") + 1]).read() if "-S" in cmd else ""
        calls.append({"ext": out.rsplit(".", 1)[1], "score": open(cmd[-1]).read(),
                      "ratio": (re.findall(r"<swingRatio>(.*?)</swingRatio>", style) or [None])[0],
                      "unit": (re.findall(r"<swingUnit>(.*?)</swingUnit>", style) or [None])[0]})
        if out.endswith(".svg"): shutil.copy(os.path.join(ASSETS, f"{K}.svg"), out[:-4] + "-1.svg")
    with tempfile.TemporaryDirectory() as tmp, contextlib.redirect_stdout(io.StringIO()):
        m.OUT, m.subprocess.run = tmp, musescore
        m.STRAIGHT = {K} if straight else set()
        m.render_examples({K})
        cursor = json.load(open(os.path.join(tmp, f"{K}.cursor.json")))
        return {"calls": calls, "cursor": cursor, "published": open(os.path.join(tmp, f"{K}.musicxml")).read()}
print(json.dumps({"bpm": m.BPM, "swung": render(False), "straight": render(True)}))
`;
const version = spawnSync("python3", ["-c", "import sys; print(*sys.version_info[:2])"], { encoding: "utf8" });
const [major, minor] = (version.stdout ?? "").trim().split(" ").map(Number);
const skip = version.status !== 0 || major < 3 || (major === 3 && minor < 12) ? "needs python3 >= 3.12" : false;

let cached;
const probed = () => {
  if (cached) return cached;
  const run = spawnSync("python3", ["-B", "-c", probe], {
    encoding: "utf8",
    env: {
      ...process.env,
      MSCORE: "/usr/bin/false",
      PROBE_MODULE: path.join(root, "scripts/sheet-music/block-chords.py"),
    },
  });
  assert.equal(run.status, 0, run.stderr);
  return (cached = JSON.parse(run.stdout));
};
const near = (a, b) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 0.001);
// The beats the fourteen blocks start on, over two bars.
const barBeats = (offbeat) => [0, offbeat, 1, 1 + offbeat, 2, 2 + offbeat, 3];
const beats = (offbeat) => [0, 4].flatMap((bar) => barBeats(offbeat).map((b) => bar + b));
const starts = ({ cursor }) => cursor.map((e) => (e.t * probed().bpm) / 60);

test("times the cursor of a swung score at two thirds of the beat on the offbeats", { skip }, () => {
  const at = starts(probed().swung);
  assert.ok(near(at, beats(2 / 3)), at.join(" "));
});

test("ends each chord where the next one starts, so the lit keys follow the swing too", { skip }, () => {
  const { cursor } = probed().swung;
  cursor.slice(1).forEach((e, i) => assert.equal(cursor[i].end, e.t));
  assert.ok(near([(cursor.at(-1).end * probed().bpm) / 60], [8]), "the last chord ends on the bar line");
});

test("has MuseScore swing the audio in eighths, and leaves the notation's render alone", { skip }, () => {
  const [svg, mp3] = probed().swung.calls;
  assert.deepEqual([svg.ext, svg.ratio], ["svg", null]);
  assert.deepEqual([mp3.ext, mp3.unit, mp3.ratio], ["mp3", "eighth", "67"]);
});

test("writes a swung score in plain even eighths, with nothing added to it", { skip }, () => {
  assert.doesNotMatch(probed().swung.published, /<swing>/);
});

test("plays a score marked STRAIGHT as written: no swing in the audio or the cursor", { skip }, () => {
  const { straight } = probed();
  assert.equal(straight.calls.find((c) => c.ext === "mp3").ratio, null);
  const at = starts(straight);
  assert.ok(near(at, beats(1 / 2)), at.join(" "));
});

test("says so in the MusicXML of a STRAIGHT score, for whatever renders its audio", { skip }, () => {
  assert.match(probed().straight.published, /<sound tempo="92"><swing><straight\/><\/swing><\/sound>/);
});
